// Formato de importes y porcentajes sobre el texto que envía el servidor (DEC-024): el cliente no
// calcula importes ni los pasa por número. "14500.00" → "$14.500"; "14500.50" → "$14.500,50".

const groupThousands = (digits) => {
  const groups = [];
  for (let end = digits.length; end > 0; end -= 3) groups.unshift(digits.slice(Math.max(end - 3, 0), end));
  return groups.join('.');
};

/** Quita los ceros finales de la parte decimal ("50" → "5", "00" → ""). */
const trimZeros = (decimals) => {
  let end = decimals.length;
  while (end > 0 && decimals[end - 1] === '0') end -= 1;
  return decimals.slice(0, end);
};

export const fMoneyText = (text) => {
  if (text === null || text === undefined || text === '') return '—';
  const [integer, decimals = ''] = String(text).split('.');
  const negative = integer.startsWith('-');
  const grouped = groupThousands(negative ? integer.slice(1) : integer);
  const cents = trimZeros(decimals) ? `,${decimals.padEnd(2, '0').slice(0, 2)}` : '';
  return `${negative ? '-' : ''}$${grouped}${cents}`;
};

/** "19.00" → "19 %"; "5.50" → "5,5 %". */
export const fPercentText = (text) => {
  if (text === null || text === undefined || text === '') return '—';
  const [integer, decimals = ''] = String(text).split('.');
  const rest = trimZeros(decimals);
  const fraction = rest ? `,${rest}` : '';
  return `${integer}${fraction} %`;
};
