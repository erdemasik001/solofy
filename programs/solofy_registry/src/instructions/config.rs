use anchor_lang::prelude::*;

use crate::{
    error::RegistryError,
    program::SolofyRegistry,
    state::{Config, ConfigParams},
    CONFIG_SEED,
};

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    #[account(
        constraint = program.programdata_address()? == Some(program_data.key())
            @ RegistryError::NotUpgradeAuthority
    )]
    pub program: Program<'info, SolofyRegistry>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(admin.key())
            @ RegistryError::NotUpgradeAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED],
        bump = config.bump,
        has_one = admin @ RegistryError::Unauthorized
    )]
    pub config: Account<'info, Config>,
}

pub fn handle_initialize(ctx: Context<InitializeConfig>, params: ConfigParams) -> Result<()> {
    params.validate()?;
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.bump = ctx.bumps.config;
    config.apply(params);
    Ok(())
}

pub fn handle_update(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
    params.validate()?;
    ctx.accounts.config.apply(params);
    Ok(())
}
