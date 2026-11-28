//! Conservative consensus, kept free of accounts and syscalls so it can be tested exhaustively.

use std::cmp::Ordering;

use anchor_lang::prelude::*;

use crate::{
    error::RegistryError,
    state::{ClaimStatus, Verdict},
    MAX_SLASH_BPS,
};

/// Any disagreement is `Disputed`; otherwise one side needs `quorum` votes.
/// `BuildFailed` votes are deliberately not an input: they support neither side.
pub fn compute_status(match_count: u16, mismatch_count: u16, quorum: u8) -> ClaimStatus {
    let quorum = u16::from(quorum);
    if match_count > 0 && mismatch_count > 0 {
        ClaimStatus::Disputed
    } else if match_count >= quorum && mismatch_count == 0 {
        ClaimStatus::Verified
    } else if mismatch_count >= quorum && match_count == 0 {
        ClaimStatus::Rejected
    } else {
        ClaimStatus::Pending
    }
}

/// The side that loses stake: the strict minority of Match against Mismatch. A tie slashes nobody,
/// and `BuildFailed` is never slashed.
pub fn losing_verdict(match_count: u16, mismatch_count: u16) -> Option<Verdict> {
    match match_count.cmp(&mismatch_count) {
        Ordering::Greater if mismatch_count > 0 => Some(Verdict::Mismatch),
        Ordering::Less if match_count > 0 => Some(Verdict::Match),
        _ => None,
    }
}

/// `stake * slash_bps / 10000`, rounded down. Never more than the stake.
pub fn slash_amount(stake: u64, slash_bps: u16) -> Result<u64> {
    require!(slash_bps <= MAX_SLASH_BPS, RegistryError::InvalidSlashBps);
    let amount = u128::from(stake) * u128::from(slash_bps) / u128::from(MAX_SLASH_BPS);
    u64::try_from(amount).map_err(|_| error!(RegistryError::MathOverflow))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Tally {
    pub match_count: u16,
    pub mismatch_count: u16,
    pub build_failed_count: u16,
}

impl Tally {
    pub fn record(&mut self, verdict: Verdict) -> Result<()> {
        let counter = match verdict {
            Verdict::Match => &mut self.match_count,
            Verdict::Mismatch => &mut self.mismatch_count,
            Verdict::BuildFailed => &mut self.build_failed_count,
        };
        *counter = counter.checked_add(1).ok_or(RegistryError::MathOverflow)?;
        Ok(())
    }

    pub fn status(&self, quorum: u8) -> ClaimStatus {
        compute_status(self.match_count, self.mismatch_count, quorum)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ClaimStatus::{Disputed, Pending, Rejected, Verified};

    #[test]
    fn covers_the_named_combinations() {
        let q = 2;
        assert_eq!(compute_status(0, 0, q), Pending);
        assert_eq!(compute_status(2, 0, q), Verified);
        assert_eq!(compute_status(1, 0, q), Pending);
        assert_eq!(compute_status(1, 1, q), Disputed);
        assert_eq!(compute_status(0, 2, q), Rejected);
        assert_eq!(compute_status(0, 1, q), Pending);
        assert_eq!(compute_status(2, 1, q), Disputed);
        assert_eq!(compute_status(1, 5, q), Disputed);
    }

    #[test]
    fn matches_the_rule_for_every_small_tally_and_quorum() {
        for quorum in 1u8..=5 {
            for matches in 0u16..=8 {
                for mismatches in 0u16..=8 {
                    let expected = match (matches, mismatches) {
                        (m, n) if m > 0 && n > 0 => Disputed,
                        (m, 0) if m >= u16::from(quorum) => Verified,
                        (0, n) if n >= u16::from(quorum) => Rejected,
                        _ => Pending,
                    };
                    assert_eq!(
                        compute_status(matches, mismatches, quorum),
                        expected,
                        "match={matches} mismatch={mismatches} quorum={quorum}"
                    );
                }
            }
        }
    }

    #[test]
    fn build_failed_votes_for_neither_side() {
        let mut tally = Tally::default();
        for _ in 0..5 {
            tally.record(Verdict::BuildFailed).unwrap();
        }
        assert_eq!(tally.status(2), Pending);

        tally.record(Verdict::Match).unwrap();
        assert_eq!(tally.status(2), Pending);
        tally.record(Verdict::Match).unwrap();
        assert_eq!(tally.status(2), Verified);
        tally.record(Verdict::BuildFailed).unwrap();
        assert_eq!(tally.status(2), Verified);

        tally.record(Verdict::Mismatch).unwrap();
        assert_eq!(tally.status(2), Disputed);
        assert_eq!(tally.build_failed_count, 6);
    }

    #[test]
    fn only_a_strict_minority_loses() {
        assert_eq!(losing_verdict(1, 3), Some(Verdict::Match));
        assert_eq!(losing_verdict(3, 1), Some(Verdict::Mismatch));
        assert_eq!(losing_verdict(1, 1), None);
        assert_eq!(losing_verdict(2, 2), None);
        assert_eq!(losing_verdict(0, 0), None);
        // With nobody on the other side there is nobody to slash.
        assert_eq!(losing_verdict(3, 0), None);
        assert_eq!(losing_verdict(0, 3), None);
    }

    #[test]
    fn slash_amount_is_a_rounded_down_share_of_the_stake() {
        assert_eq!(slash_amount(500_000_000, 5_000).unwrap(), 250_000_000);
        assert_eq!(slash_amount(3, 5_000).unwrap(), 1);
        assert_eq!(slash_amount(500_000_000, 0).unwrap(), 0);
        assert_eq!(slash_amount(0, 5_000).unwrap(), 0);
        assert_eq!(slash_amount(u64::MAX, 10_000).unwrap(), u64::MAX);
        assert!(slash_amount(1, 10_001).is_err());
    }

    #[test]
    fn counter_overflow_is_an_error() {
        let mut tally = Tally {
            match_count: u16::MAX,
            ..Tally::default()
        };
        assert!(tally.record(Verdict::Match).is_err());
    }
}
