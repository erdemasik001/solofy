//! The source side of a claim: validation and the canonical hash.

use anchor_lang::prelude::*;
use solana_sha256_hasher::hashv;

use crate::{
    error::RegistryError, COMMIT_LEN, MAX_BASE_IMAGE_LEN, MAX_LIBRARY_NAME_LEN, MAX_MOUNT_PATH_LEN,
    MAX_REPO_URL_LEN,
};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct SourceParams {
    pub repo_url: String,
    pub commit: String,
    pub library_name: String,
    pub mount_path: String,
    pub base_image: Option<String>,
}

impl SourceParams {
    /// Rejects inputs that would let one source have two hashes, or two sources share one.
    pub fn validate(&self) -> Result<()> {
        require!(!self.repo_url.is_empty(), RegistryError::EmptyRepoUrl);
        require!(
            self.base_image.as_deref() != Some(""),
            RegistryError::EmptyBaseImage
        );
        // Limits are in bytes.
        require!(
            self.repo_url.len() <= MAX_REPO_URL_LEN
                && self.library_name.len() <= MAX_LIBRARY_NAME_LEN
                && self.mount_path.len() <= MAX_MOUNT_PATH_LEN
                && self.base_image_or_empty().len() <= MAX_BASE_IMAGE_LEN,
            RegistryError::SourceFieldTooLong
        );
        require!(
            self.commit.len() == COMMIT_LEN
                && self
                    .commit
                    .bytes()
                    .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')),
            RegistryError::InvalidCommit
        );
        require!(
            [
                self.repo_url.as_str(),
                self.library_name.as_str(),
                self.mount_path.as_str(),
                self.base_image_or_empty(),
            ]
            .iter()
            .all(|field| !field.contains('\0')),
            RegistryError::SourceFieldHasNul
        );
        Ok(())
    }

    fn base_image_or_empty(&self) -> &str {
        self.base_image.as_deref().unwrap_or("")
    }

    /// sha256(repo_url ‖ 0 ‖ commit ‖ 0 ‖ library_name ‖ 0 ‖ mount_path ‖ 0 ‖ base_image_or_empty)
    pub fn hash(&self) -> [u8; 32] {
        hashv(&[
            self.repo_url.as_bytes(),
            &[0],
            self.commit.as_bytes(),
            &[0],
            self.library_name.as_bytes(),
            &[0],
            self.mount_path.as_bytes(),
            &[0],
            self.base_image_or_empty().as_bytes(),
        ])
        .to_bytes()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source() -> SourceParams {
        SourceParams {
            repo_url: "https://github.com/erdemasik001/solofy".into(),
            commit: "0123456789abcdef0123456789abcdef01234567".into(),
            library_name: "target_hello".into(),
            mount_path: "examples/target-hello".into(),
            base_image: None,
        }
    }

    fn rejected(change: impl FnOnce(&mut SourceParams), expected: RegistryError) {
        let mut params = source();
        change(&mut params);
        assert_eq!(params.validate().unwrap_err(), expected.into());
    }

    /// The expected value was computed outside this crate (Python hashlib).
    #[test]
    fn hash_matches_an_independent_implementation() {
        let hex: String = source().hash().iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex,
            "be164ec68338a6f3bdb9098fac819b8e81032691746127c0af0061ece4f54124"
        );
    }

    #[test]
    fn accepts_fields_at_their_limits() {
        let mut params = source();
        params.repo_url = "r".repeat(MAX_REPO_URL_LEN);
        params.library_name = "l".repeat(MAX_LIBRARY_NAME_LEN);
        params.mount_path = "m".repeat(MAX_MOUNT_PATH_LEN);
        params.base_image = Some("b".repeat(MAX_BASE_IMAGE_LEN));
        assert!(params.validate().is_ok());
    }

    #[test]
    fn rejects_invalid_fields() {
        use RegistryError::*;
        rejected(|s| s.repo_url.clear(), EmptyRepoUrl);
        rejected(|s| s.base_image = Some(String::new()), EmptyBaseImage);
        rejected(|s| s.repo_url = "r".repeat(201), SourceFieldTooLong);
        rejected(|s| s.library_name = "l".repeat(65), SourceFieldTooLong);
        rejected(|s| s.mount_path = "m".repeat(129), SourceFieldTooLong);
        rejected(|s| s.base_image = Some("b".repeat(129)), SourceFieldTooLong);
        rejected(|s| s.commit.truncate(39), InvalidCommit);
        rejected(|s| s.commit.push('0'), InvalidCommit);
        rejected(|s| s.commit = s.commit.to_uppercase(), InvalidCommit);
        rejected(|s| s.commit = "g".repeat(40), InvalidCommit);
        rejected(|s| s.repo_url.push('\0'), SourceFieldHasNul);
        rejected(|s| s.library_name.push('\0'), SourceFieldHasNul);
        rejected(|s| s.mount_path.push('\0'), SourceFieldHasNul);
        rejected(|s| s.base_image = Some("a\0".into()), SourceFieldHasNul);
    }
}
