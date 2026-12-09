# Stop billing when budget is reached

import base64
import json

import functions_framework
from googleapiclient import discovery

PROJECT = "projects/spendly-d801e"


@functions_framework.cloud_event
def stop_billing(event):
    msg = json.loads(base64.b64decode(event.data["message"]["data"]).decode())
    cost, budget = msg.get("costAmount", 0), msg.get("budgetAmount", 0)
    print(f"cost {cost} / budget {budget}")
    if cost < budget:
        return

    billing = discovery.build("cloudbilling", "v1", cache_discovery=False)
    info = billing.projects().getBillingInfo(name=PROJECT).execute()
    if info.get("billingEnabled"):
        billing.projects().updateBillingInfo(name=PROJECT, body={"billingAccountName": ""}).execute()
        print("Billing turned off for", PROJECT)
