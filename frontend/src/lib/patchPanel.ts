const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function nextAvailableLetter(usedLetters: Set<string>): string {
  for (const letter of LETTERS) {
    if (!usedLetters.has(letter)) {
      return letter;
    }
  }
  return LETTERS[0];
}
