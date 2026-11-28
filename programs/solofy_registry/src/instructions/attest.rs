use anchor_lang::prelude::*;

use crate::{
    consensus::Tally,
    error::RegistryError,
    programdata::load_deployment,
    state::{Attestation, Claim, Config, Verdict, Verifier, VerifierStatus},
    ATTESTATION_SEED, CONFIG_SEED, VERIFIER_SEED,
};

#[derive(Accounts)]
pub struct Attest<'info> {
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
    #[account(
        mut,
        has_one = target_program @ RegistryError::ProgramDataMismatch,
        has_one = program_data @ RegistryError::ProgramDataMismatch
    )]
    pub claim: Box<Account<'info, Claim>>,
    /// `init` makes a second attestation by the same verifier fail.
    #[account(
        init,
        payer = authority,
        space = 8 + Attestation::INIT_SPACE,
        seeds = [ATTESTATION_SEED, claim.key().as_ref(), authority.key().as_ref()],
        bump
    )]
    pub attestation: Box<Account<'info, Attestation>>,
    /// CHECK: must equal `claim.target_program`; validated by `load_deployment`.
    pub target_program: UncheckedAccount<'info>,
    /// CHECK: must equal `claim.program_data`; validated by `load_deployment`.
    pub program_data: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_attest(
    ctx: Context<Attest>,
    verdict: Verdict,
    rebuilt_hash: [u8; 32],
    onchain_hash: [u8; 32],
) -> Result<()> {
    let verifier = &mut ctx.accounts.verifier;
    require!(
        verifier.status == VerifierStatus::Active,
        RegistryError::VerifierNotActive
    );
    require!(
        verifier.stake >= ctx.accounts.config.min_stake,
        RegistryError::StakeBelowMinimum
    );

    let slot = Clock::get()?.slot;
    let claim = &mut ctx.accounts.claim;
    require!(
        !claim.finalized && !claim.window_closed(slot)?,
        RegistryError::AttestationWindowClosed
    );
    let deployment = load_deployment(&ctx.accounts.target_program, &ctx.accounts.program_data)?;
    require!(
        deployment.slot == claim.deploy_slot,
        RegistryError::TargetUpgraded
    );

    claim.first_attest_slot.get_or_insert(slot);
    let mut tally = Tally {
        match_count: claim.match_count,
        mismatch_count: claim.mismatch_count,
        build_failed_count: claim.build_failed_count,
    };
    tally.record(verdict)?;
    claim.match_count = tally.match_count;
    claim.mismatch_count = tally.mismatch_count;
    claim.build_failed_count = tally.build_failed_count;
    claim.status = tally.status(claim.quorum);

    verifier.attest_count = verifier
        .attest_count
        .checked_add(1)
        .ok_or(RegistryError::MathOverflow)?;

    ctx.accounts.attestation.set_inner(Attestation {
        claim: ctx.accounts.claim.key(),
        verifier: ctx.accounts.authority.key(),
        verdict,
        rebuilt_hash,
        onchain_hash,
        slot,
        slashed: false,
        bump: ctx.bumps.attestation,
    });
    Ok(())
}
