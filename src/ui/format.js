const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const numberFormat = new Intl.NumberFormat('en-GB');

export function formatDate(unixSeconds) {
  return dateFormat.format(new Date(unixSeconds * 1000));
}

export function formatNumber(number) {
  return numberFormat.format(number);
}

export function countOf(number, singular, plural = `${singular}s`) {
  return `${formatNumber(number)} ${number === 1 ? singular : plural}`;
}
