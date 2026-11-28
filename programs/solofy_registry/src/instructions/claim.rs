use anchor_lang::prelude::*;

use crate::{
    error::RegistryError,
    programdata::load_deployment,
    source::SourceParams,
    state::{Claim, ClaimStatus, Config},
    CLAIM_SEED, CONFIG_SEED,
};

#[derive(Accounts)]
#[instruction(source: SourceParams, source_hash: [u8; 32], deploy_slot: u64)]
pub struct CreateClaim<'info> {
    #[account(mut)]
    pub requester: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = requester,
        space = 8 + Claim::INIT_SPACE,
        seeds = [
            CLAIM_SEED,
            target_program.key().as_ref(),
            &deploy_slot.to_le_bytes(),
            source_hash.as_ref(),
        ],
        bump
    )]
    pub claim: Box<Account<'info, Claim>>,
    /// CHECK: validated by `load_deployment`.
    pub target_program: UncheckedAccount<'info>,
    /// CHECK: validated by `load_deployment`.
    pub program_data: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_claim(
    ctx: Context<CreateClaim>,
    source: SourceParams,
    source_hash: [u8; 32],
    deploy_slot: u64,
    otter_pda: Option<Pubkey>,
) -> Result<()> {
    source.validate()?;
    require!(
        source.hash() == source_hash,
        RegistryError::SourceHashMismatch
    );
    // `deploy_slot` is only an argument so it can be a seed. The chain decides its value.
    let deployment = load_deployment(&ctx.accounts.target_program, &ctx.accounts.program_data)?;
    require!(
        deployment.slot == deploy_slot,
        RegistryError::DeploySlotMismatch
    );

    let config = &ctx.accounts.config;
    ctx.accounts.claim.set_inner(Claim {
        target_program: ctx.accounts.target_program.key(),
        program_data: ctx.accounts.program_data.key(),
        deploy_slot: deployment.slot,
        source_hash,
        requester: ctx.accounts.requester.key(),
        created_slot: Clock::get()?.slot,
        quorum: config.quorum,
        attest_window_slots: config.attest_window_slots,
        slash_bps: config.slash_bps,
        match_count: 0,
        mismatch_count: 0,
        build_failed_count: 0,
        status: ClaimStatus::Pending,
        finalized: false,
        final_status: ClaimStatus::Pending,
        bump: ctx.bumps.claim,
        first_attest_slot: None,
        repo_url: source.repo_url,
        commit: source.commit,
        library_name: source.library_name,
        mount_path: source.mount_path,
        base_image: source.base_image,
        otter_pda,
    });
    Ok(())
}
