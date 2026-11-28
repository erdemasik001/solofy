/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/solofy_registry.json`.
 */
export type SolofyRegistry = {
  "address": "7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP",
  "metadata": {
    "name": "solofyRegistry",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Solofy on-chain program: solofy_registry"
  },
  "instructions": [
    {
      "name": "addStake",
      "discriminator": [
        58,
        135,
        189,
        105,
        160,
        120,
        165,
        224
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "verifier"
          ]
        },
        {
          "name": "verifier",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "attest",
      "docs": [
        "Records one verifier's immutable verdict on a claim and recomputes its status."
      ],
      "discriminator": [
        83,
        148,
        120,
        119,
        144,
        139,
        117,
        160
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "verifier"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "verifier",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        },
        {
          "name": "claim",
          "writable": true
        },
        {
          "name": "attestation",
          "docs": [
            "`init` makes a second attestation by the same verifier fail."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  97,
                  116,
                  116,
                  101,
                  115,
                  116,
                  97,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "claim"
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        },
        {
          "name": "targetProgram",
          "relations": [
            "claim"
          ]
        },
        {
          "name": "programData",
          "relations": [
            "claim"
          ]
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "verdict",
          "type": {
            "defined": {
              "name": "verdict"
            }
          }
        },
        {
          "name": "rebuiltHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "onchainHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "createClaim",
      "docs": [
        "Opens a claim about the target's current deployment. `deploy_slot` must equal the slot in",
        "the target's ProgramData, so the requester cannot choose it."
      ],
      "discriminator": [
        71,
        122,
        43,
        84,
        240,
        165,
        215,
        181
      ],
      "accounts": [
        {
          "name": "requester",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "claim",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  105,
                  109
                ]
              },
              {
                "kind": "account",
                "path": "targetProgram"
              },
              {
                "kind": "arg",
                "path": "deploySlot"
              },
              {
                "kind": "arg",
                "path": "sourceHash"
              }
            ]
          }
        },
        {
          "name": "targetProgram"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "source",
          "type": {
            "defined": {
              "name": "sourceParams"
            }
          }
        },
        {
          "name": "sourceHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "deploySlot",
          "type": "u64"
        },
        {
          "name": "otterPda",
          "type": {
            "option": "pubkey"
          }
        }
      ]
    },
    {
      "name": "finalizeClaim",
      "docs": [
        "Fixes the final status once the window has closed. Anyone may call this."
      ],
      "discriminator": [
        86,
        162,
        202,
        241,
        136,
        125,
        52,
        149
      ],
      "accounts": [
        {
          "name": "claim",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "heartbeat",
      "discriminator": [
        202,
        104,
        56,
        6,
        240,
        170,
        63,
        134
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "verifier"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "verifier",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "initializeConfig",
      "docs": [
        "Creates the config. Only the program's upgrade authority may call this; it becomes the admin."
      ],
      "discriminator": [
        208,
        127,
        21,
        1,
        194,
        190,
        196,
        70
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "program",
          "address": "7PtiwEYkhaVaXqCX2aGtoeP2Edi9QyL19BCkrE85eNmP"
        },
        {
          "name": "programData"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "configParams"
            }
          }
        }
      ]
    },
    {
      "name": "registerVerifier",
      "docs": [
        "Registers the signer as a verifier and moves `stake` lamports into its account."
      ],
      "discriminator": [
        67,
        234,
        172,
        169,
        184,
        188,
        145,
        156
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "verifier",
          "docs": [
            "`init` makes a second registration fail, including after exiting."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "name",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "stake",
          "type": "u64"
        }
      ]
    },
    {
      "name": "requestUnstake",
      "docs": [
        "Starts unbonding. The stake stays locked, and slashable, until the unbonding period ends."
      ],
      "discriminator": [
        44,
        154,
        110,
        253,
        160,
        202,
        54,
        34
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "verifier"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "verifier",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "slash",
      "docs": [
        "Burns part of the stake of a verifier on the losing side of a finalized claim. Anyone may",
        "call this, once per attestation."
      ],
      "discriminator": [
        204,
        141,
        18,
        161,
        8,
        177,
        92,
        142
      ],
      "accounts": [
        {
          "name": "claim",
          "relations": [
            "attestation"
          ]
        },
        {
          "name": "attestation",
          "writable": true
        },
        {
          "name": "verifier",
          "docs": [
            "The verifier that signed the attestation, whatever its status: unbonding does not protect it."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "attestation.verifier",
                "account": "attestation"
              }
            ]
          }
        },
        {
          "name": "incinerator",
          "writable": true,
          "address": "1nc1nerator11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "updateConfig",
      "docs": [
        "Replaces the config parameters. Admin only."
      ],
      "discriminator": [
        29,
        158,
        252,
        191,
        10,
        83,
        219,
        99
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "configParams"
            }
          }
        }
      ]
    },
    {
      "name": "withdrawStake",
      "docs": [
        "Returns the stake after the unbonding period. The account is kept as history."
      ],
      "discriminator": [
        153,
        8,
        22,
        138,
        105,
        176,
        87,
        66
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true,
          "relations": [
            "verifier"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "verifier",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  101,
                  114,
                  105,
                  102,
                  105,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "authority"
              }
            ]
          }
        }
      ],
      "args": []
    }
  ],
  "accounts": [
    {
      "name": "attestation",
      "discriminator": [
        152,
        125,
        183,
        86,
        36,
        146,
        121,
        73
      ]
    },
    {
      "name": "claim",
      "discriminator": [
        155,
        70,
        22,
        176,
        123,
        215,
        246,
        102
      ]
    },
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "verifier",
      "discriminator": [
        195,
        177,
        185,
        71,
        72,
        61,
        77,
        112
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "notUpgradeAuthority",
      "msg": "Only the program upgrade authority may initialize the config"
    },
    {
      "code": 6001,
      "name": "unauthorized",
      "msg": "Only the config admin may do this"
    },
    {
      "code": 6002,
      "name": "invalidMinStake",
      "msg": "min_stake must be greater than zero"
    },
    {
      "code": 6003,
      "name": "invalidQuorum",
      "msg": "quorum must be at least 1"
    },
    {
      "code": 6004,
      "name": "invalidSlotPeriod",
      "msg": "slot periods must be greater than zero"
    },
    {
      "code": 6005,
      "name": "invalidSlashBps",
      "msg": "slash_bps must not exceed 10000"
    },
    {
      "code": 6006,
      "name": "unbondingTooShort",
      "msg": "unbonding_slots must be at least twice attest_window_slots"
    },
    {
      "code": 6007,
      "name": "stakeBelowMinimum",
      "msg": "Stake is below the configured minimum"
    },
    {
      "code": 6008,
      "name": "zeroAmount",
      "msg": "Amount must be greater than zero"
    },
    {
      "code": 6009,
      "name": "verifierNotActive",
      "msg": "Verifier is not active"
    },
    {
      "code": 6010,
      "name": "verifierNotUnbonding",
      "msg": "Verifier is not unbonding"
    },
    {
      "code": 6011,
      "name": "unbondingNotFinished",
      "msg": "The unbonding period has not ended"
    },
    {
      "code": 6012,
      "name": "belowRentExempt",
      "msg": "Verifier account would drop below the rent-exempt minimum"
    },
    {
      "code": 6013,
      "name": "unsupportedLoader",
      "msg": "Target is not owned by the upgradeable BPF loader (loader v4 and non-upgradeable loaders are not supported)"
    },
    {
      "code": 6014,
      "name": "notAProgram",
      "msg": "Target account is not an upgradeable program account"
    },
    {
      "code": 6015,
      "name": "programDataMismatch",
      "msg": "program_data does not belong to the target program"
    },
    {
      "code": 6016,
      "name": "programClosed",
      "msg": "The target program has been closed"
    },
    {
      "code": 6017,
      "name": "emptyRepoUrl",
      "msg": "repo_url must not be empty"
    },
    {
      "code": 6018,
      "name": "sourceFieldTooLong",
      "msg": "A source field is longer than allowed"
    },
    {
      "code": 6019,
      "name": "sourceFieldHasNul",
      "msg": "Source fields must not contain a NUL byte"
    },
    {
      "code": 6020,
      "name": "invalidCommit",
      "msg": "commit must be exactly 40 lowercase hex characters"
    },
    {
      "code": 6021,
      "name": "emptyBaseImage",
      "msg": "base_image must be omitted rather than empty"
    },
    {
      "code": 6022,
      "name": "sourceHashMismatch",
      "msg": "source_hash does not match the source fields"
    },
    {
      "code": 6023,
      "name": "deploySlotMismatch",
      "msg": "deploy_slot is not the target's current deployment slot"
    },
    {
      "code": 6024,
      "name": "attestationWindowClosed",
      "msg": "The attestation window is closed"
    },
    {
      "code": 6025,
      "name": "targetUpgraded",
      "msg": "The target program was upgraded after this claim was created"
    },
    {
      "code": 6026,
      "name": "windowStillOpen",
      "msg": "The attestation window is still open or has not started"
    },
    {
      "code": 6027,
      "name": "alreadyFinalized",
      "msg": "The claim is already finalized"
    },
    {
      "code": 6028,
      "name": "claimNotFinalized",
      "msg": "The claim is not finalized"
    },
    {
      "code": 6029,
      "name": "attestationClaimMismatch",
      "msg": "The attestation belongs to another claim"
    },
    {
      "code": 6030,
      "name": "alreadySlashed",
      "msg": "This attestation has already been slashed"
    },
    {
      "code": 6031,
      "name": "notOnLosingSide",
      "msg": "This verdict is not on the losing side of the claim"
    },
    {
      "code": 6032,
      "name": "notIncinerator",
      "msg": "Slashed stake must go to the incinerator"
    },
    {
      "code": 6033,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow"
    }
  ],
  "types": [
    {
      "name": "attestation",
      "docs": [
        "One verifier's verdict on one claim. No instruction updates it after creation, apart from",
        "the `slashed` flag set by slashing."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "claim",
            "type": "pubkey"
          },
          {
            "name": "verifier",
            "docs": [
              "The verifier's authority key (not its PDA)."
            ],
            "type": "pubkey"
          },
          {
            "name": "verdict",
            "type": {
              "defined": {
                "name": "verdict"
              }
            }
          },
          {
            "name": "rebuiltHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "onchainHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "slot",
            "type": "u64"
          },
          {
            "name": "slashed",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "claim",
      "docs": [
        "Asks: was this deployment of this program built from this source?",
        "",
        "Field order matters. Everything up to and including `bump` has a fixed size, so readers (the",
        "gate, account filters) can rely on fixed offsets. Variable-size fields come last."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "targetProgram",
            "type": "pubkey"
          },
          {
            "name": "programData",
            "type": "pubkey"
          },
          {
            "name": "deploySlot",
            "docs": [
              "ProgramData slot at creation, read on-chain."
            ],
            "type": "u64"
          },
          {
            "name": "sourceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "requester",
            "type": "pubkey"
          },
          {
            "name": "createdSlot",
            "type": "u64"
          },
          {
            "name": "quorum",
            "docs": [
              "Copied from the config at creation, so later config changes do not affect this claim."
            ],
            "type": "u8"
          },
          {
            "name": "attestWindowSlots",
            "docs": [
              "Copied from the config at creation."
            ],
            "type": "u64"
          },
          {
            "name": "slashBps",
            "docs": [
              "Copied from the config at creation, so the penalty cannot change after verifiers vote."
            ],
            "type": "u16"
          },
          {
            "name": "matchCount",
            "type": "u16"
          },
          {
            "name": "mismatchCount",
            "type": "u16"
          },
          {
            "name": "buildFailedCount",
            "type": "u16"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "claimStatus"
              }
            }
          },
          {
            "name": "finalized",
            "type": "bool"
          },
          {
            "name": "finalStatus",
            "docs": [
              "Meaningful only when `finalized` is true."
            ],
            "type": {
              "defined": {
                "name": "claimStatus"
              }
            }
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "firstAttestSlot",
            "docs": [
              "The first attestation starts the window."
            ],
            "type": {
              "option": "u64"
            }
          },
          {
            "name": "repoUrl",
            "type": "string"
          },
          {
            "name": "commit",
            "type": "string"
          },
          {
            "name": "libraryName",
            "type": "string"
          },
          {
            "name": "mountPath",
            "type": "string"
          },
          {
            "name": "baseImage",
            "type": {
              "option": "string"
            }
          },
          {
            "name": "otterPda",
            "docs": [
              "Informational only and not covered by `source_hash`. Do not take build parameters from it."
            ],
            "type": {
              "option": "pubkey"
            }
          }
        ]
      }
    },
    {
      "name": "claimStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "pending"
          },
          {
            "name": "verified"
          },
          {
            "name": "disputed"
          },
          {
            "name": "rejected"
          }
        ]
      }
    },
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "minStake",
            "type": "u64"
          },
          {
            "name": "quorum",
            "type": "u8"
          },
          {
            "name": "attestWindowSlots",
            "type": "u64"
          },
          {
            "name": "unbondingSlots",
            "type": "u64"
          },
          {
            "name": "slashBps",
            "type": "u16"
          },
          {
            "name": "heartbeatTtlSlots",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "configParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "minStake",
            "type": "u64"
          },
          {
            "name": "quorum",
            "type": "u8"
          },
          {
            "name": "attestWindowSlots",
            "type": "u64"
          },
          {
            "name": "unbondingSlots",
            "type": "u64"
          },
          {
            "name": "slashBps",
            "type": "u16"
          },
          {
            "name": "heartbeatTtlSlots",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "sourceParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "repoUrl",
            "type": "string"
          },
          {
            "name": "commit",
            "type": "string"
          },
          {
            "name": "libraryName",
            "type": "string"
          },
          {
            "name": "mountPath",
            "type": "string"
          },
          {
            "name": "baseImage",
            "type": {
              "option": "string"
            }
          }
        ]
      }
    },
    {
      "name": "verdict",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "match"
          },
          {
            "name": "mismatch"
          },
          {
            "name": "buildFailed"
          }
        ]
      }
    },
    {
      "name": "verifier",
      "docs": [
        "The stake is held as this account's lamports above the rent-exempt minimum."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "name",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "stake",
            "type": "u64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "verifierStatus"
              }
            }
          },
          {
            "name": "registeredSlot",
            "type": "u64"
          },
          {
            "name": "lastHeartbeatSlot",
            "docs": [
              "0 until the first heartbeat."
            ],
            "type": "u64"
          },
          {
            "name": "unbondRequestedSlot",
            "docs": [
              "0 until unstaking is requested."
            ],
            "type": "u64"
          },
          {
            "name": "attestCount",
            "type": "u32"
          },
          {
            "name": "slashedTotal",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "verifierStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "active"
          },
          {
            "name": "unbonding"
          },
          {
            "name": "exited"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "attestationSeed",
      "type": "bytes",
      "value": "[97, 116, 116, 101, 115, 116, 97, 116, 105, 111, 110]"
    },
    {
      "name": "claimSeed",
      "type": "bytes",
      "value": "[99, 108, 97, 105, 109]"
    },
    {
      "name": "configSeed",
      "type": "bytes",
      "value": "[99, 111, 110, 102, 105, 103]"
    },
    {
      "name": "incinerator",
      "docs": [
        "Lamports sent here are burned by the runtime, so nobody profits from a slash."
      ],
      "type": "pubkey",
      "value": "1nc1nerator11111111111111111111111111111111"
    },
    {
      "name": "verifierSeed",
      "type": "bytes",
      "value": "[118, 101, 114, 105, 102, 105, 101, 114]"
    }
  ]
};
