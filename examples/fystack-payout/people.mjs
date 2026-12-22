// The list of people to pay: people.csv, one person a line. Money moves by it, so a line that
// cannot be read stops the payout instead of being guessed at.

const COLUMNS = ["reference", "name", "number", "amount"];

/** The people in the text of people.csv. Throws an Error that says which line is wrong. */
export function readPeople(text) {
  // A spreadsheet may start the file with a mark, and end its lines the way Windows does.
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const cells = (line) => line.split(",").map((cell) => cell.trim());
  if (cells(lines[0]).join() !== COLUMNS.join()) {
    throw new Error(`the first line has to be ${COLUMNS.join()}`);
  }
  const people = [];
  for (const [index, line] of lines.entries()) {
    if (index === 0 || line.trim() === "") continue;
    const row = cells(line);
    const where = `line ${index + 1}`;
    if (row.length !== COLUMNS.length || row.some((cell) => cell === "" || cell.includes('"'))) {
      throw new Error(`${where} has to be ${COLUMNS.join()}, with no comma or quote in a name`);
    }
    const [reference, name, number, amount] = row;
    if (!/^\d+(\.\d{1,7})?$/.test(amount) || Number(amount) === 0) {
      throw new Error(`${where} has "${amount}" where an amount such as 1 or 2.5 belongs`);
    }
    if (people.some((person) => person.reference === reference)) {
      throw new Error(`${where} has the reference of an earlier line, "${reference}"`);
    }
    people.push({ reference, name, number, amount });
  }
  return people;
}
