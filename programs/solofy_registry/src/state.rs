use anchor_lang::prelude::*;

use crate::{error::RegistryError, MAX_SLASH_BPS, MIN_UNBONDING_WINDOWS};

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
