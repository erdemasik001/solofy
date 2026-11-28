use anchor_lang::prelude::*;

use crate::{
    consensus::{losing_verdict, slash_amount},
    error::RegistryError,
    state::{Attestation, Claim, Verifier},
    INCINERATOR, VERIFIER_SEED,
};

#[derive(Accounts)]
pub struct FinalizeClaim<'info> {
    #[account(mut)]
    pub claim: Box<Account<'info, Claim>>,
}

#[derive(Accounts)]
pub struct Slash<'info> {
    pub claim: Box<Account<'info, Claim>>,
    #[account(mut, has_one = claim @ RegistryError::AttestationClaimMismatch)]
    pub attestation: Box<Account<'info, Attestation>>,
    /// The verifier that signed the attestation, whatever its status: unbonding does not protect it.
    #[account(
        mut,
        seeds = [VERIFIER_SEED, attestation.verifier.as_ref()],
        bump = verifier.bump
    )]
    pub verifier: Account<'info, Verifier>,
    /// CHECK: only receives lamports; the address is fixed.
    #[account(mut, address = INCINERATOR @ RegistryError::NotIncinerator)]
    pub incinerator: UncheckedAccount<'info>,
}

pub fn handle_finalize_claim(ctx: Context<FinalizeClaim>) -> Result<()> {
    let slot = Clock::get()?.slot;
    let claim = &mut ctx.accounts.claim;
    require!(!claim.finalized, RegistryError::AlreadyFinalized);
    require!(claim.window_closed(slot)?, RegistryError::WindowStillOpen);
    claim.finalized = true;
    claim.final_status = claim.status;
    Ok(())
}

pub fn handle_slash(ctx: Context<Slash>) -> Result<()> {
    let claim = &ctx.accounts.claim;
    require!(claim.finalized, RegistryError::ClaimNotFinalized);
    require!(
        !ctx.accounts.attestation.slashed,
        RegistryError::AlreadySlashed
    );
    require!(
        losing_verdict(claim.match_count, claim.mismatch_count)
            == Some(ctx.accounts.attestation.verdict),
        RegistryError::NotOnLosingSide
    );

    let amount = slash_amount(ctx.accounts.verifier.stake, claim.slash_bps)?;
    let info = ctx.accounts.verifier.to_account_info();
    let rent_exempt = Rent::get()?.minimum_balance(info.data_len());
    let remaining = info
        .lamports()
        .checked_sub(amount)
        .ok_or(RegistryError::BelowRentExempt)?;
    require!(remaining >= rent_exempt, RegistryError::BelowRentExempt);

    ctx.accounts.verifier.sub_lamports(amount)?;
    ctx.accounts.incinerator.add_lamports(amount)?;

    let verifier = &mut ctx.accounts.verifier;
    verifier.stake = verifier
        .stake
        .checked_sub(amount)
        .ok_or(RegistryError::MathOverflow)?;
    verifier.slashed_total = verifier
        .slashed_total
        .checked_add(amount)
        .ok_or(RegistryError::MathOverflow)?;
    ctx.accounts.attestation.slashed = true;
    Ok(())
}
