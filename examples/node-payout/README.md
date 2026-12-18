# Pay a list of phone numbers

A file with phone numbers, and a program that pays them one by one on the test network.

```sh
npm install
npm start -- --dry-run     # looks everybody up and sends nothing
npm start                  # pays from a new wallet with free test money
```

[people.csv](people.csv) has one number that is linked, one that nobody has linked and one with a typo, so you see what each of them looks like. To pay from a test wallet of your own, put its secret key into `MERGEN_SECRET`.

Two things to copy into your own program:

- **Keep numbers, not addresses.** A person can move their number to another wallet, and the file stays right.
- **Remember who you paid.** The program writes the mark of each person to `known.json`. If a number belongs to somebody else the next time, that line is not paid.
