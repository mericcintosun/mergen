"""Pays a phone number from Python: one HTTP request, one contract call.

    pip install stellar-sdk
    python pay.py

Everything here is on Stellar's test network: a made-up number and free test money.
"""

import re

import requests  # comes with stellar-sdk
from stellar_sdk import Keypair, Network, scval
from stellar_sdk.contract import ContractClient

NUMBER = "+447700900100"
NUMBER_SERVICE = "https://mergen-pi.vercel.app/svc/attester"
RPC = "https://soroban-testnet.stellar.org"
# From contracts/deployments/demo.json in the Mergen repository.
PAY = "CC5SE2YCUM22JPMCK6Q26RYWRGCDRXTWGZOUEE2GOIIQFYDYCPMG6SJA"
XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
# Whose word counts that a number belongs to a wallet: for the demo's made-up numbers, the demo's.
# Say it here: whoever answers the lookup should not choose who is believed.
ATTESTER = "GDNNW4FTXVVXTPFDT5JJTPXPCGMP6U6QGOSRQAO3XYCQTZASL6YW4Z25"

# The lookup below takes the number service's word for which record is the number's. For a
# made-up number that is the word that counts anyway. A real number is vouched for by a contract,
# so that nobody has to believe a service, and this lookup would bring that belief back. Mergen's
# SDK and its command line tool find a real number without it.
if not re.fullmatch(r"\+447700900[0-9]{3}", NUMBER):
    raise SystemExit(
        "Nothing was sent. This example pays made-up numbers only: +44 7700 900 000 to 999."
    )


# 1. Who is behind the number? It travels in the body of the request, never in the address.
found = requests.post(f"{NUMBER_SERVICE}/v1/lookup", json={"number": NUMBER}, timeout=30).json()
if found["status"] != "found":
    raise SystemExit(f"Nothing was sent. The lookup says: {found['status']}")
record = found["record"]
# 2. Your app shows the payer who this is, here, and goes on only after a yes.

# A new payer with free test money. Yours has a key already.
payer = Keypair.random()
requests.get("https://friendbot.stellar.org", params={"addr": payer.public_key}, timeout=30)

# 3. The payment. The contract looks the number up again and refuses if it leads elsewhere.
payment = ContractClient(PAY, RPC, Network.TESTNET_NETWORK_PASSPHRASE).invoke(
    "pay",
    [
        scval.to_address(payer.public_key),  # from
        scval.to_bytes(bytes.fromhex(record["identifier"])),
        scval.to_vec([scval.to_address(ATTESTER)]),
        scval.to_uint64(0),  # max_age: any link that has not ended
        scval.to_address(XLM),
        scval.to_int128(10_000_000),  # 1 XLM
        scval.to_address(record["owner"]),  # the wallet the payer was shown
        scval.to_bool(True),  # accept_new: the payer knows if the number is newly linked
        scval.to_string("Hello from Python"),  # a public note
        scval.to_void(),  # worth: there is no exchange rate to check
    ],
    source=payer.public_key,
    signer=payer,
)
payment.sign_and_submit()
print(f"Paid. https://stellar.expert/explorer/testnet/tx/{payment.send_transaction_response.hash}")
