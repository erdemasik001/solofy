//! Minimal native program used as a verification target.

use solana_account_info::AccountInfo;
use solana_msg::msg;
use solana_program_entrypoint::{entrypoint, ProgramResult};
use solana_pubkey::Pubkey;

/// Changing this constant must change the program hash.
pub const GREETING_VERSION: u64 = 1;

entrypoint!(process_instruction);

pub fn process_instruction(
    _program_id: &Pubkey,
    _accounts: &[AccountInfo],
    _instruction_data: &[u8],
) -> ProgramResult {
    msg!("hello from solofy target, version {}", GREETING_VERSION);
    Ok(())
}
