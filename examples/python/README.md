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

It pays the demo's made-up numbers, +44 7700 900 000 to 999, and stops at any other. The request takes the number service's word for which record is the number's. The demo vouches for its made-up numbers itself, so nothing is lost there. A real number is vouched for by a contract, so that nobody has to believe a service: pay those with the [SDK](../../packages/sdk) or the [command line tool](../../packages/cli), which do not ask a service whose number it is. That needs their code from this repository: the versions on npm (0.2.3) do not find a real number that was linked with a proof.

To show the three pictures of the person, take [pictures.json](../../packages/core/pictures.json) and the `mark` of the record:

```python
mark = record["mark"]
words = [pictures[(mark >> shift) & 127]["en"] for shift in (0, 7, 14)]
```
