use anchor_lang::prelude::*;

#[error_code]
pub enum RegistryError {
    #[msg("Only the program upgrade authority may initialize the config")]
    NotUpgradeAuthority,
    #[msg("Only the config admin may do this")]
    Unauthorized,
    #[msg("min_stake must be greater than zero")]
    InvalidMinStake,
    #[msg("quorum must be at least 1")]
    InvalidQuorum,
    #[msg("slot periods must be greater than zero")]
    InvalidSlotPeriod,
    #[msg("slash_bps must not exceed 10000")]
    InvalidSlashBps,
    #[msg("unbonding_slots must be at least twice attest_window_slots")]
    UnbondingTooShort,
    #[msg("Stake is below the configured minimum")]
    StakeBelowMinimum,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Verifier is not active")]
    VerifierNotActive,
    #[msg("Verifier is not unbonding")]
    VerifierNotUnbonding,
    #[msg("The unbonding period has not ended")]
    UnbondingNotFinished,
    #[msg("Verifier account would drop below the rent-exempt minimum")]
    BelowRentExempt,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
