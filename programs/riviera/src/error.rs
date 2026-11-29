use anchor_lang::prelude::*;

#[error_code]
pub enum RivieraError {
    #[msg("The casino is halted")]
    Halted,
    #[msg("The casino only accepts withdrawals right now")]
    WithdrawOnly,
    #[msg("Only the house authority can do this")]
    NotAdmin,
    #[msg("Amount is below the minimum")]
    AmountTooSmall,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("The vault does not hold enough SOL to back this withdrawal")]
    VaultInsufficient,
    #[msg("Unknown game type")]
    UnknownGame,
    #[msg("Buy-in limits are invalid")]
    InvalidLimits,
    #[msg("The buy-in is outside the table limits")]
    BuyInOutOfRange,
    #[msg("The table is closed")]
    TableClosed,
    #[msg("The table is full")]
    TableFull,
    #[msg("The shoe identifier must increase")]
    ShoeOutOfOrder,
    #[msg("The public seed can only be locked after the commit slot")]
    EntropyTooEarly,
    #[msg("The shoe is not in the expected state")]
    WrongShoeState,
    #[msg("The ORAO randomness account does not match this shoe")]
    WrongRandomnessAccount,
    #[msg("The ORAO randomness is not fulfilled yet")]
    RandomnessPending,
    #[msg("The slot hashes sysvar is invalid")]
    InvalidSlotHashes,
    #[msg("sha256(seed) does not match the commitment")]
    CommitmentMismatch,
    #[msg("Settlement does not sum to zero")]
    NotZeroSum,
    #[msg("This round was already settled")]
    RoundAlreadySettled,
    #[msg("A seat balance would become negative")]
    NegativeBalance,
    #[msg("Remaining accounts do not match the deltas")]
    BadRemainingAccounts,
    #[msg("Seat does not belong to this table")]
    SeatTableMismatch,
    #[msg("Profile does not belong to this seat's player")]
    ProfileMismatch,
    #[msg("The house reserve cannot cover this payout")]
    ReserveInsufficient,
    #[msg("Rake is only allowed at poker tables and is capped at 10%")]
    InvalidRake,
    #[msg("The house only plays at poker tables opened with house bots")]
    HouseAtPoker,
    #[msg("Force leave is only possible after ten minutes without settlement")]
    ForceLeaveTooEarly,
    #[msg("The seat still holds chips; leave the table first")]
    SeatNotEmpty,
    #[msg("Agent identifier is too long")]
    AgentIdTooLong,
    #[msg("Name or URI is too long")]
    StringTooLong,
    #[msg("This badge was already awarded")]
    BadgeAlreadyAwarded,
    #[msg("Badge identifier must be below 64")]
    BadgeOutOfRange,
    #[msg("The badge collection is not configured")]
    NoBadgeCollection,
    #[msg("Season mismatch")]
    WrongSeason,
    #[msg("The shoe must be revealed before it is closed")]
    ShoeNotRevealed,
    #[msg("Too many seats in one settlement")]
    TooManySeats,
}
