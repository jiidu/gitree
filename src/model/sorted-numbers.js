/** How many numbers in a sorted list are smaller than the limit. */
export function countBelow(sortedNumbers, limit) {
  let low = 0;
  let high = sortedNumbers.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sortedNumbers[middle] < limit) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}
