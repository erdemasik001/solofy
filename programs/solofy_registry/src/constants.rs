use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";

#[constant]
pub const VERIFIER_SEED: &[u8] = b"verifier";

pub const MAX_SLASH_BPS: u16 = 10_000;

/// Unbonding must last at least this many attestation windows, so that time remains to finalize and
/// slash after a window closes.
pub const MIN_UNBONDING_WINDOWS: u64 = 2;
