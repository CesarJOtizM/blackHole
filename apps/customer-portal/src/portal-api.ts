import {
  type BillingOutcome,
  type BuyerMasks,
  type PortalBilling,
  readBillingOutcome,
  readBuyerMasks,
  readRememberedBilling,
} from "#src/cloud.js";

const post = async (url: string, body: object): Promise<Response | null> => {
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return null;
  }
};

const readJson = async (response: Response | null): Promise<unknown> => {
  if (response === null) {
    return null;
  }

  try {
    return await response.json();
  } catch {
    return null;
  }
};

interface Holder {
  token: string;
  documentType: string;
  documentNumber: string;
}

const now = (): string => new Date().toISOString();

export const lookUpBuyer = async (
  holder: Holder,
): Promise<BuyerMasks | null> => {
  const response = await post("/portal/buyers", { ...holder, at: now() });

  return response?.ok ? readBuyerMasks(await readJson(response)) : null;
};

export interface BillingSubmission extends Holder {
  personType: string;
  name: string;
  email: string;
  municipalityCode: string;
  consent: { accepted: boolean; policyVersion: string; policyLink: string };
  remember: boolean;
}

/** Null when the cloud did not answer: the screen must not claim success. */
export const sendBilling = async (
  submission: BillingSubmission,
): Promise<BillingOutcome | null> => {
  const response = await post("/portal/billing-data", {
    ...submission,
    at: now(),
  });

  return readBillingOutcome(await readJson(response));
};

export const requestRememberedCode = async (
  holder: Holder,
): Promise<boolean> => {
  const response = await post("/portal/remembered-codes", {
    ...holder,
    at: now(),
  });

  return response?.status === 202;
};

export const verifyRememberedCode = async (
  holder: Holder,
  code: string,
): Promise<PortalBilling | null> => {
  const response = await post("/portal/remembered-codes/verify", {
    ...holder,
    code,
    at: now(),
  });

  return response?.ok ? readRememberedBilling(await readJson(response)) : null;
};

export const deleteRememberedData = async (
  holder: Holder,
  code: string,
): Promise<boolean> => {
  const response = await post("/portal/billing-data/deletion", {
    ...holder,
    code,
    at: now(),
  });

  return response?.ok === true;
};
