//! Solofy registry: verifier stake, verification claims and attestations.
//! This version covers the config and the verifier lifecycle.

use anchor_lang::prelude::*;

pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

pub use constants::*;
pub use error::*;
pub use instructions::*;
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
}
