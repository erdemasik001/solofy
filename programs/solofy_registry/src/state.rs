use anchor_lang::prelude::*;

use crate::{
    error::RegistryError, COMMIT_LEN, MAX_BASE_IMAGE_LEN, MAX_LIBRARY_NAME_LEN, MAX_MOUNT_PATH_LEN,
    MAX_REPO_URL_LEN, MAX_SLASH_BPS, MIN_UNBONDING_WINDOWS,
};

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub min_stake: u64,
    pub quorum: u8,
    pub attest_window_slots: u64,
    pub unbonding_slots: u64,
    pub slash_bps: u16,
    pub heartbeat_ttl_slots: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct ConfigParams {
    pub min_stake: u64,
    pub quorum: u8,
    pub attest_window_slots: u64,
    pub unbonding_slots: u64,
    pub slash_bps: u16,
    pub heartbeat_ttl_slots: u64,
}

impl ConfigParams {
    pub fn validate(&self) -> Result<()> {
        require!(self.min_stake > 0, RegistryError::InvalidMinStake);
        require!(self.quorum >= 1, RegistryError::InvalidQuorum);
        require!(
            self.attest_window_slots > 0
                && self.unbonding_slots > 0
                && self.heartbeat_ttl_slots > 0,
            RegistryError::InvalidSlotPeriod
        );
        require!(
            self.slash_bps <= MAX_SLASH_BPS,
            RegistryError::InvalidSlashBps
        );
        let min_unbonding = self
            .attest_window_slots
            .checked_mul(MIN_UNBONDING_WINDOWS)
            .ok_or(RegistryError::MathOverflow)?;
        require!(
            self.unbonding_slots >= min_unbonding,
            RegistryError::UnbondingTooShort
        );
        Ok(())
    }
}

impl Config {
    pub fn apply(&mut self, params: ConfigParams) {
        self.min_stake = params.min_stake;
        self.quorum = params.quorum;
        self.attest_window_slots = params.attest_window_slots;
        self.unbonding_slots = params.unbonding_slots;
        self.slash_bps = params.slash_bps;
        self.heartbeat_ttl_slots = params.heartbeat_ttl_slots;
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum VerifierStatus {
    Active,
    Unbonding,
    Exited,
}

/// The stake is held as this account's lamports above the rent-exempt minimum.
#[account]
#[derive(InitSpace)]
pub struct Verifier {
    pub authority: Pubkey,
    pub name: [u8; 32],
    pub stake: u64,
    pub status: VerifierStatus,
    pub registered_slot: u64,
    /// 0 until the first heartbeat.
    pub last_heartbeat_slot: u64,
    /// 0 until unstaking is requested.
    pub unbond_requested_slot: u64,
    pub attest_count: u32,
    pub slashed_total: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum ClaimStatus {
    Pending,
    Verified,
    Disputed,
    Rejected,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum Verdict {
    Match,
    Mismatch,
    BuildFailed,
}

/// Asks: was this deployment of this program built from this source?
///
/// Field order matters. Everything up to and including `bump` has a fixed size, so readers (the
/// gate, account filters) can rely on fixed offsets. Variable-size fields come last.
#[account]
#[derive(InitSpace)]
pub struct Claim {
    pub target_program: Pubkey,
    pub program_data: Pubkey,
    /// ProgramData slot at creation, read on-chain.
    pub deploy_slot: u64,
    pub source_hash: [u8; 32],
    pub requester: Pubkey,
    pub created_slot: u64,
    /// Copied from the config at creation, so later config changes do not affect this claim.
    pub quorum: u8,
    /// Copied from the config at creation.
    pub attest_window_slots: u64,
    /// Copied from the config at creation, so the penalty cannot change after verifiers vote.
    pub slash_bps: u16,
    pub match_count: u16,
    pub mismatch_count: u16,
    pub build_failed_count: u16,
    pub status: ClaimStatus,
    pub finalized: bool,
    /// Meaningful only when `finalized` is true.
    pub final_status: ClaimStatus,
    pub bump: u8,
    /// The first attestation starts the window.
    pub first_attest_slot: Option<u64>,
    #[max_len(MAX_REPO_URL_LEN)]
    pub repo_url: String,
    #[max_len(COMMIT_LEN)]
    pub commit: String,
    #[max_len(MAX_LIBRARY_NAME_LEN)]
    pub library_name: String,
    #[max_len(MAX_MOUNT_PATH_LEN)]
    pub mount_path: String,
    #[max_len(MAX_BASE_IMAGE_LEN)]
    pub base_image: Option<String>,
    /// Informational only and not covered by `source_hash`. Do not take build parameters from it.
    pub otter_pda: Option<Pubkey>,
}

impl Claim {
    /// The window is open until `attest_window_slots` have passed since the first attestation.
    /// A claim nobody has attested to has no deadline yet.
    pub fn window_closed(&self, now: u64) -> Result<bool> {
        match self.first_attest_slot {
            None => Ok(false),
            Some(first) => {
                let end = first
                    .checked_add(self.attest_window_slots)
                    .ok_or(RegistryError::MathOverflow)?;
                Ok(now >= end)
            }
        }
    }
}

/// One verifier's verdict on one claim. No instruction updates it after creation, apart from
/// the `slashed` flag set by slashing.
#[account]
#[derive(InitSpace)]
pub struct Attestation {
    pub claim: Pubkey,
    /// The verifier's authority key (not its PDA).
    pub verifier: Pubkey,
    pub verdict: Verdict,
    pub rebuilt_hash: [u8; 32],
    pub onchain_hash: [u8; 32],
    pub slot: u64,
    pub slashed: bool,
    pub bump: u8,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn devnet_defaults() -> ConfigParams {
        ConfigParams {
            min_stake: 500_000_000,
            quorum: 2,
            attest_window_slots: 1_500,
            unbonding_slots: 3_000,
            slash_bps: 5_000,
            heartbeat_ttl_slots: 750,
        }
    }

    fn rejected(change: impl FnOnce(&mut ConfigParams), expected: RegistryError) {
        let mut params = devnet_defaults();
        change(&mut params);
        assert_eq!(params.validate().unwrap_err(), expected.into());
    }

    #[test]
    fn accepts_devnet_defaults_and_boundaries() {
        assert!(devnet_defaults().validate().is_ok());
        let mut params = devnet_defaults();
        params.slash_bps = MAX_SLASH_BPS;
        params.quorum = 1;
        assert!(params.validate().is_ok());
    }

    #[test]
    fn rejects_invalid_parameters() {
        rejected(|p| p.min_stake = 0, RegistryError::InvalidMinStake);
        rejected(|p| p.quorum = 0, RegistryError::InvalidQuorum);
        rejected(
            |p| p.attest_window_slots = 0,
            RegistryError::InvalidSlotPeriod,
        );
        rejected(|p| p.unbonding_slots = 0, RegistryError::InvalidSlotPeriod);
        rejected(
            |p| p.heartbeat_ttl_slots = 0,
            RegistryError::InvalidSlotPeriod,
        );
        rejected(|p| p.slash_bps = 10_001, RegistryError::InvalidSlashBps);
        rejected(
            |p| p.unbonding_slots = 2_999,
            RegistryError::UnbondingTooShort,
        );
        rejected(
            |p| p.attest_window_slots = u64::MAX,
            RegistryError::MathOverflow,
        );
    }
}
