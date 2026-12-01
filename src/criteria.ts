// Owalski's audit criteria: which of the bank's documents counts when they disagree. Real auditors work to written
// criteria; these are Owalski's, public in README.md, and used word for word by the answering step and the tiebreak.
// Added 2026-12-01 after its first two findings (MSB) trusted a card page's "Miễn phí thường niên" over the fee
// schedule's "KHUT: Miễn phí | KH khác: 200.000 VND/năm".
export const CRITERIA = [
    'Audit criteria: (1) when the bank\'s card page and its fee schedule ("biểu phí") disagree, the fee schedule wins;',
    'look for the fee schedule even when the card page states the fee.',
    '(2) when a fee depends on the customer group (e.g. "KHUT"/priority customers vs "KH khác"/other customers), the',
    'value is the standard customer\'s fee; quote the line that shows both.',
    '(3) a promotion or a waiver condition ("miễn phí năm đầu", "hoàn phí khi chi tiêu...") does not change the fee itself.',
].join(' ');
