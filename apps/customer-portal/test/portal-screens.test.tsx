import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BillingDataScreen } from "#src/billing-data-screen.js";
import { InvoiceLinkScreen } from "#src/invoice-link-screen.js";

type Reply = { status: number; body: unknown };

const stubPortal = (replies: Record<string, Reply>) => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const reply = replies[String(input)] ?? { status: 404, body: {} };

    return Response.json(reply.body, { status: reply.status });
  });

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
};

const sentBody = (fetchMock: ReturnType<typeof stubPortal>, url: string) => {
  const call = fetchMock.mock.calls.find(([input]) => String(input) === url);
  const init = call?.[1] as RequestInit | undefined;

  return JSON.parse(String(init?.body ?? "null"));
};

const fill = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

const fillBilling = () => {
  fill("Número de documento", "1234567890");
  fill("Nombre o razón social", "Ada Lovelace");
  fill("Correo", "ada@example.com");
  fill("Código DANE del municipio", "11001");
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("given a pre-bill token, when /d/:token is shown, then billing fields, the policy consent, and the remember choice are offered", () => {
  stubPortal({});
  render(<BillingDataScreen token="pre-bill-token" />);

  expect(
    screen.getByRole("heading", { name: "Factura a tu nombre" }),
  ).toBeTruthy();
  for (const label of [
    "Tipo de documento",
    "Número de documento",
    "Tipo de persona",
    "Nombre o razón social",
    "Correo",
    "Código DANE del municipio",
  ]) {
    expect(screen.getByLabelText(label)).toBeTruthy();
  }
  expect(
    screen.getByRole("checkbox", { name: /acepto la política/i }),
  ).toBeTruthy();
  expect(
    screen.getByRole("checkbox", { name: /recordar mis datos/i }),
  ).toBeTruthy();
});

it("given the policy is not accepted, when the customer sends data, then nothing is posted", () => {
  const fetchMock = stubPortal({});
  render(<BillingDataScreen token="pre-bill-token" />);
  fillBilling();

  expect(
    (screen.getByRole("button", { name: "Enviar datos" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Enviar datos" }));

  expect(
    fetchMock.mock.calls.some(
      ([input]) => String(input) === "/portal/billing-data",
    ),
  ).toBe(false);
});

it("given accepted policy and the remember choice, when the cloud stores the data, then the screen confirms only after that answer", async () => {
  const fetchMock = stubPortal({
    "/portal/billing-data": { status: 200, body: { outcome: "stored" } },
  });
  render(<BillingDataScreen token="pre-bill-token" />);
  fillBilling();
  fireEvent.click(
    screen.getByRole("checkbox", { name: /acepto la política/i }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: /recordar mis datos/i }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Enviar datos" }));

  expect(await screen.findByText(/datos enviados/i)).toBeTruthy();
  expect(sentBody(fetchMock, "/portal/billing-data")).toMatchObject({
    token: "pre-bill-token",
    documentType: "13",
    documentNumber: "1234567890",
    personType: "natural",
    name: "Ada Lovelace",
    email: "ada@example.com",
    municipalityCode: "11001",
    consent: { accepted: true },
    remember: true,
  });
});

it("given a NIT with a wrong check digit, when the cloud rejects it, then the document field shows the error and nothing is confirmed", async () => {
  stubPortal({
    "/portal/billing-data": {
      status: 422,
      body: { outcome: "field_error", field: "documentNumber" },
    },
  });
  render(<BillingDataScreen token="pre-bill-token" />);
  fillBilling();
  fireEvent.click(
    screen.getByRole("checkbox", { name: /acepto la política/i }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Enviar datos" }));

  await waitFor(() => {
    expect(
      screen.getByLabelText("Número de documento").getAttribute("aria-invalid"),
    ).toBe("true");
  });
  expect(screen.queryByText(/datos enviados/i)).toBeNull();
});

it("given remembered data, when the customer asks for a code and confirms it, then the fields are filled and the code is not kept", async () => {
  const setItem = vi.spyOn(Storage.prototype, "setItem");
  const fetchMock = stubPortal({
    "/portal/remembered-codes": {
      status: 202,
      body: { outcome: "requested" },
    },
    "/portal/remembered-codes/verify": {
      status: 200,
      body: {
        outcome: "revealed",
        billing: {
          documentType: "13",
          documentNumber: "1234567890",
          personType: "natural",
          name: "Ada Lovelace",
          email: "ada@example.com",
          municipalityCode: "11001",
        },
      },
    },
  });
  render(<BillingDataScreen token="pre-bill-token" />);
  fill("Número de documento", "1234567890");

  fireEvent.click(
    screen.getByRole("button", { name: "Usar mis datos guardados" }),
  );
  const code = await screen.findByLabelText("Código de un solo uso");
  fireEvent.change(code, { target: { value: "482915" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar código" }));

  await waitFor(() => {
    expect(
      (screen.getByLabelText("Nombre o razón social") as HTMLInputElement)
        .value,
    ).toBe("Ada Lovelace");
  });
  expect(sentBody(fetchMock, "/portal/remembered-codes")).toMatchObject({
    token: "pre-bill-token",
    documentNumber: "1234567890",
  });
  expect(sentBody(fetchMock, "/portal/remembered-codes/verify")).toMatchObject({
    code: "482915",
  });
  expect(screen.queryByLabelText("Código de un solo uso")).toBeNull();
  expect(setItem).not.toHaveBeenCalled();
  setItem.mockRestore();
});

it("given a wrong code, when it is confirmed, then nothing is filled and the customer can try again", async () => {
  stubPortal({
    "/portal/remembered-codes": {
      status: 202,
      body: { outcome: "requested" },
    },
  });
  render(<BillingDataScreen token="pre-bill-token" />);
  fill("Número de documento", "1234567890");
  fireEvent.click(
    screen.getByRole("button", { name: "Usar mis datos guardados" }),
  );
  fireEvent.change(await screen.findByLabelText("Código de un solo uso"), {
    target: { value: "000000" },
  });

  fireEvent.click(screen.getByRole("button", { name: "Confirmar código" }));

  const alert = await screen.findByRole("alert");
  expect(within(alert).getByText(/código no es válido/i)).toBeTruthy();
  expect(
    (screen.getByLabelText("Nombre o razón social") as HTMLInputElement).value,
  ).toBe("");
});

it("given a received code, when the customer deletes remembered data, then the cloud gets that code and the screen confirms the deletion", async () => {
  const fetchMock = stubPortal({
    "/portal/remembered-codes": {
      status: 202,
      body: { outcome: "requested" },
    },
    "/portal/billing-data/deletion": {
      status: 200,
      body: { outcome: "deleted" },
    },
  });
  render(<BillingDataScreen token="pre-bill-token" />);
  fill("Número de documento", "1234567890");
  fireEvent.click(
    screen.getByRole("button", { name: "Usar mis datos guardados" }),
  );
  fireEvent.change(await screen.findByLabelText("Código de un solo uso"), {
    target: { value: "482915" },
  });

  fireEvent.click(
    screen.getByRole("button", { name: "Borrar mis datos guardados" }),
  );

  expect(await screen.findByText(/borramos tus datos guardados/i)).toBeTruthy();
  expect(sentBody(fetchMock, "/portal/billing-data/deletion")).toMatchObject({
    token: "pre-bill-token",
    documentNumber: "1234567890",
    code: "482915",
  });
  expect(screen.queryByLabelText("Código de un solo uso")).toBeNull();
});

it("given an invoice link, when it is pending and then accepted, then the screen shows in process and then the PDF", () => {
  const view = render(
    <InvoiceLinkScreen link="ref.hmac" status="in_process" />,
  );

  expect(screen.getByRole("status").textContent).toMatch(/in process/i);
  expect(screen.queryByRole("link", { name: "PDF" })).toBeNull();

  view.rerender(<InvoiceLinkScreen link="ref.hmac" status="ready" />);

  expect(
    screen.getByRole("link", { name: "PDF" }).getAttribute("href"),
  ).toContain("ref.hmac");
});
