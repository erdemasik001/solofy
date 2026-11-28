//! Reads a target program's current deployment from its loader accounts.

use anchor_lang::{
    prelude::*,
    solana_program::bpf_loader_upgradeable::{self, UpgradeableLoaderState},
    AccountDeserialize,
};

use crate::error::RegistryError;

#[derive(Clone, Copy, Debug)]
pub struct Deployment {
    /// Slot of the latest deploy or upgrade.
    pub slot: u64,
    /// `None` when the program can no longer be upgraded.
    pub upgrade_authority: Option<Pubkey>,
}

/// Checks that `program_data` is the target's ProgramData account, then reads it.
/// Only the upgradeable loader (v3) is supported.
pub fn load_deployment(target: &AccountInfo, program_data: &AccountInfo) -> Result<Deployment> {
    require_keys_eq!(
        *target.owner,
        bpf_loader_upgradeable::ID,
        RegistryError::UnsupportedLoader
    );
    let programdata_address = match read_state(target) {
        Some(UpgradeableLoaderState::Program {
            programdata_address,
        }) => programdata_address,
        _ => return err!(RegistryError::NotAProgram),
    };
    require_keys_eq!(
        program_data.key(),
        programdata_address,
        RegistryError::ProgramDataMismatch
    );
    // A closed program leaves its ProgramData address without a loader-owned account.
    require_keys_eq!(
        *program_data.owner,
        bpf_loader_upgradeable::ID,
        RegistryError::ProgramClosed
    );
    match read_state(program_data) {
        Some(UpgradeableLoaderState::ProgramData {
            slot,
            upgrade_authority_address,
        }) => Ok(Deployment {
            slot,
            upgrade_authority: upgrade_authority_address,
        }),
        _ => err!(RegistryError::ProgramClosed),
    }
}

/// `None` if the account does not hold a readable loader state. Callers turn that into an error.
fn read_state(account: &AccountInfo) -> Option<UpgradeableLoaderState> {
    let data = account.try_borrow_data().ok()?;
    UpgradeableLoaderState::try_deserialize(&mut &data[..]).ok()
}
