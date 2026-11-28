use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";

#[constant]
pub const VERIFIER_SEED: &[u8] = b"verifier";

#[constant]
pub const CLAIM_SEED: &[u8] = b"claim";

#[constant]
pub const ATTESTATION_SEED: &[u8] = b"attestation";

pub const MAX_REPO_URL_LEN: usize = 200;
pub const COMMIT_LEN: usize = 40;
pub const MAX_LIBRARY_NAME_LEN: usize = 64;
pub const MAX_MOUNT_PATH_LEN: usize = 128;
pub const MAX_BASE_IMAGE_LEN: usize = 128;

/// Lamports sent here are burned by the runtime, so nobody profits from a slash.
#[constant]
pub const INCINERATOR: Pubkey = pubkey!("1nc1nerator11111111111111111111111111111111");

pub const MAX_SLASH_BPS: u16 = 10_000;

/// Unbonding must last at least this many attestation windows, so that time remains to finalize and
/// slash after a window closes.
pub const MIN_UNBONDING_WINDOWS: u64 = 2;
