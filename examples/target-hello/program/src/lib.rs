//! Minimal native program used as a verification target.
//! It moves no funds: it only logs its constants, so builds can be told apart.

use solana_account_info::AccountInfo;
use solana_msg::msg;
use solana_program_entrypoint::{entrypoint, ProgramResult};
use solana_pubkey::Pubkey;

/// Changing this constant must change the program hash.
pub const GREETING_VERSION: u64 = 1;

/// Fee this source claims to charge, in basis points (30 = 0.3%). Demo value, only logged.
pub const FEE_BPS: u64 = 3000;

entrypoint!(process_instruction);

pub fn process_instruction(
    _program_id: &Pubkey,
    _accounts: &[AccountInfo],
    _instruction_data: &[u8],
) -> ProgramResult {
    msg!(
        "hello from solofy target, version {}, fee {} bps",
        GREETING_VERSION,
        FEE_BPS
    );
    Ok(())
}
