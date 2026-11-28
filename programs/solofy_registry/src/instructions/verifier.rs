use anchor_lang::{
    prelude::*,
    system_program::{transfer, Transfer},
};

use crate::{
    error::RegistryError,
    state::{Config, Verifier, VerifierStatus},
    CONFIG_SEED, VERIFIER_SEED,
};

#[derive(Accounts)]
pub struct RegisterVerifier<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// `init` makes a second registration fail, including after exiting.
    #[account(
        init,
        payer = authority,
        space = 8 + Verifier::INIT_SPACE,
        seeds = [VERIFIER_SEED, authority.key().as_ref()],
        bump
    )]
    pub verifier: Account<'info, Verifier>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AddStake<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [VERIFIER_SEED, authority.key().as_ref()],
        bump = verifier.bump,
        has_one = authority
    )]
    pub verifier: Account<'info, Verifier>,
    pub system_program: Program<'info, System>,
}

/// Accounts for instructions where a verifier acts on its own record.
#[derive(Accounts)]
pub struct UpdateVerifier<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        seeds = [VERIFIER_SEED, authority.key().as_ref()],
        bump = verifier.bump,
        has_one = authority
    )]
    pub verifier: Account<'info, Verifier>,
}

pub fn handle_register(ctx: Context<RegisterVerifier>, name: [u8; 32], stake: u64) -> Result<()> {
    require!(
        stake >= ctx.accounts.config.min_stake,
        RegistryError::StakeBelowMinimum
    );

    let verifier = &mut ctx.accounts.verifier;
    verifier.authority = ctx.accounts.authority.key();
    verifier.name = name;
    verifier.stake = stake;
    verifier.status = VerifierStatus::Active;
    verifier.registered_slot = Clock::get()?.slot;
    verifier.last_heartbeat_slot = 0;
    verifier.unbond_requested_slot = 0;
    verifier.attest_count = 0;
    verifier.slashed_total = 0;
    verifier.bump = ctx.bumps.verifier;

    deposit(
        &ctx.accounts.authority,
        ctx.accounts.verifier.to_account_info(),
        stake,
    )
}

pub fn handle_add_stake(ctx: Context<AddStake>, amount: u64) -> Result<()> {
    require!(amount > 0, RegistryError::ZeroAmount);
    let verifier = &mut ctx.accounts.verifier;
    require!(
        verifier.status == VerifierStatus::Active,
        RegistryError::VerifierNotActive
    );
    verifier.stake = verifier
        .stake
        .checked_add(amount)
        .ok_or(RegistryError::MathOverflow)?;

    deposit(
        &ctx.accounts.authority,
        ctx.accounts.verifier.to_account_info(),
        amount,
    )
}

pub fn handle_heartbeat(ctx: Context<UpdateVerifier>) -> Result<()> {
    let verifier = &mut ctx.accounts.verifier;
    require!(
        verifier.status == VerifierStatus::Active,
        RegistryError::VerifierNotActive
    );
    verifier.last_heartbeat_slot = Clock::get()?.slot;
    Ok(())
}

pub fn handle_request_unstake(ctx: Context<UpdateVerifier>) -> Result<()> {
    let verifier = &mut ctx.accounts.verifier;
    require!(
        verifier.status == VerifierStatus::Active,
        RegistryError::VerifierNotActive
    );
    verifier.status = VerifierStatus::Unbonding;
    verifier.unbond_requested_slot = Clock::get()?.slot;
    Ok(())
}

pub fn handle_withdraw_stake(ctx: Context<UpdateVerifier>) -> Result<()> {
    let verifier = &ctx.accounts.verifier;
    require!(
        verifier.status == VerifierStatus::Unbonding,
        RegistryError::VerifierNotUnbonding
    );
    let unlock_slot = verifier
        .unbond_requested_slot
        .checked_add(ctx.accounts.config.unbonding_slots)
        .ok_or(RegistryError::MathOverflow)?;
    require!(
        Clock::get()?.slot >= unlock_slot,
        RegistryError::UnbondingNotFinished
    );

    let amount = verifier.stake;
    let info = verifier.to_account_info();
    let rent_exempt = Rent::get()?.minimum_balance(info.data_len());
    let remaining = info
        .lamports()
        .checked_sub(amount)
        .ok_or(RegistryError::BelowRentExempt)?;
    require!(remaining >= rent_exempt, RegistryError::BelowRentExempt);

    ctx.accounts.verifier.sub_lamports(amount)?;
    ctx.accounts.authority.add_lamports(amount)?;

    let verifier = &mut ctx.accounts.verifier;
    verifier.stake = 0;
    verifier.status = VerifierStatus::Exited;
    Ok(())
}

fn deposit<'info>(from: &Signer<'info>, to: AccountInfo<'info>, amount: u64) -> Result<()> {
    let accounts = Transfer {
        from: from.to_account_info(),
        to,
    };
    transfer(
        CpiContext::new(anchor_lang::system_program::ID, accounts),
        amount,
    )
}
