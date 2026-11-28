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
    #[msg("Target is not owned by the upgradeable BPF loader (loader v4 and non-upgradeable loaders are not supported)")]
    UnsupportedLoader,
    #[msg("Target account is not an upgradeable program account")]
    NotAProgram,
    #[msg("program_data does not belong to the target program")]
    ProgramDataMismatch,
    #[msg("The target program has been closed")]
    ProgramClosed,
    #[msg("repo_url must not be empty")]
    EmptyRepoUrl,
    #[msg("A source field is longer than allowed")]
    SourceFieldTooLong,
    #[msg("Source fields must not contain a NUL byte")]
    SourceFieldHasNul,
    #[msg("commit must be exactly 40 lowercase hex characters")]
    InvalidCommit,
    #[msg("base_image must be omitted rather than empty")]
    EmptyBaseImage,
    #[msg("source_hash does not match the source fields")]
    SourceHashMismatch,
    #[msg("deploy_slot is not the target's current deployment slot")]
    DeploySlotMismatch,
    #[msg("The attestation window is closed")]
    AttestationWindowClosed,
    #[msg("The target program was upgraded after this claim was created")]
    TargetUpgraded,
    #[msg("The attestation window is still open or has not started")]
    WindowStillOpen,
    #[msg("The claim is already finalized")]
    AlreadyFinalized,
    #[msg("The claim is not finalized")]
    ClaimNotFinalized,
    #[msg("The attestation belongs to another claim")]
    AttestationClaimMismatch,
    #[msg("This attestation has already been slashed")]
    AlreadySlashed,
    #[msg("This verdict is not on the losing side of the claim")]
    NotOnLosingSide,
    #[msg("Slashed stake must go to the incinerator")]
    NotIncinerator,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}
