# Pay a phone number from Python

No package of ours: one HTTP request finds the wallet behind the number, and one call to the pay contract sends the money. Any language with a Stellar SDK can do the same.

```sh
pip install stellar-sdk
python pay.py
```

```text
Paid. https://stellar.expert/explorer/testnet/tx/…
```

Run with `stellar-sdk` 13.1 on Python 3.9 and 17.0 on Python 3.12.

To show the three pictures of the person, take [pictures.json](../../packages/core/pictures.json) and the `mark` of the record:

```python
mark = record["mark"]
words = [pictures[(mark >> shift) & 127]["en"] for shift in (0, 7, 14)]
```
