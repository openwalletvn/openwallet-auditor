// Owalski's audit criteria: which of the bank's documents counts when they disagree. Real auditors work to written
// criteria; these are Owalski's, public in README.md, and used word for word by the answering step and the tiebreak.
// Added 2026-12-01 after its first two findings (MSB) trusted a card page's "Miễn phí thường niên" over the fee
// schedule's "KHUT: Miễn phí | KH khác: 200.000 VND/năm". (4) added 2026-12-16: three false alarms on foreign fees
// (BIDV #3/#4, ACB #10, VietinBank #11) each read one of two fees the bank adds on a foreign-currency purchase.
export const CRITERIA = [
    'Audit criteria: (1) when the bank\'s card page and its fee schedule ("biểu phí") disagree, the fee schedule wins;',
    'look for the fee schedule even when the card page states the fee.',
    '(2) when a fee depends on the customer group (e.g. "KHUT"/priority customers vs "KH khác"/other customers), the',
    'value is the standard customer\'s fee; quote the line that shows both.',
    '(3) a promotion or a waiver condition ("miễn phí năm đầu", "hoàn phí khi chi tiêu...") does not change the fee itself.',
    '(4) the foreign-currency transaction fee is the total of every percentage fee the bank charges on a purchase in a',
    'foreign currency (e.g. "phí xử lý giao dịch ngoại tệ" + "phí chuyển đổi ngoại tệ" / "phí chênh lệch tỷ giá"), before',
    'VAT; quote each line you add up.',
].join(' ');
