//! Solofy registry: verifier stake, verification claims and attestations.
//! Config, verifier lifecycle, claims, attestations, finalization and slashing.

use anchor_lang::prelude::*;

pub mod consensus;
pub mod constants;
pub mod error;
pub mod instructions;
pub mod programdata;
pub mod source;
pub mod state;

pub use consensus::*;
pub use constants::*;
pub use error::*;
pub use instructions::*;
pub use source::*;
pub use state::*;

declare_id!("7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP");

#[program]
pub mod solofy_registry {
    use super::*;

    /// Creates the config. Only the program's upgrade authority may call this; it becomes the admin.
    pub fn initialize_config(ctx: Context<InitializeConfig>, params: ConfigParams) -> Result<()> {
        instructions::config::handle_initialize(ctx, params)
    }

    /// Replaces the config parameters. Admin only.
    pub fn update_config(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
        instructions::config::handle_update(ctx, params)
    }

    /// Registers the signer as a verifier and moves `stake` lamports into its account.
    pub fn register_verifier(
        ctx: Context<RegisterVerifier>,
        name: [u8; 32],
        stake: u64,
    ) -> Result<()> {
        instructions::verifier::handle_register(ctx, name, stake)
    }

    pub fn add_stake(ctx: Context<AddStake>, amount: u64) -> Result<()> {
        instructions::verifier::handle_add_stake(ctx, amount)
    }

    pub fn heartbeat(ctx: Context<UpdateVerifier>) -> Result<()> {
        instructions::verifier::handle_heartbeat(ctx)
    }

    /// Starts unbonding. The stake stays locked, and slashable, until the unbonding period ends.
    pub fn request_unstake(ctx: Context<UpdateVerifier>) -> Result<()> {
        instructions::verifier::handle_request_unstake(ctx)
    }

    /// Returns the stake after the unbonding period. The account is kept as history.
    pub fn withdraw_stake(ctx: Context<UpdateVerifier>) -> Result<()> {
        instructions::verifier::handle_withdraw_stake(ctx)
    }

    /// Opens a claim about the target's current deployment. `deploy_slot` must equal the slot in
    /// the target's ProgramData, so the requester cannot choose it.
    pub fn create_claim(
        ctx: Context<CreateClaim>,
        source: SourceParams,
        source_hash: [u8; 32],
        deploy_slot: u64,
        otter_pda: Option<Pubkey>,
    ) -> Result<()> {
        instructions::claim::handle_create_claim(ctx, source, source_hash, deploy_slot, otter_pda)
    }

    /// Records one verifier's immutable verdict on a claim and recomputes its status.
    pub fn attest(
        ctx: Context<Attest>,
        verdict: Verdict,
        rebuilt_hash: [u8; 32],
        onchain_hash: [u8; 32],
    ) -> Result<()> {
        instructions::attest::handle_attest(ctx, verdict, rebuilt_hash, onchain_hash)
    }

    /// Fixes the final status once the window has closed. Anyone may call this.
    pub fn finalize_claim(ctx: Context<FinalizeClaim>) -> Result<()> {
        instructions::settlement::handle_finalize_claim(ctx)
    }

    /// Burns part of the stake of a verifier on the losing side of a finalized claim. Anyone may
    /// call this, once per attestation.
    pub fn slash(ctx: Context<Slash>) -> Result<()> {
        instructions::settlement::handle_slash(ctx)
    }
}
