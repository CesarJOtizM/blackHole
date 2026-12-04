import { Button, Field } from "@blackhole/ui";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import type { BuyerMasks, PortalBilling } from "#src/cloud.js";
import {
  deleteRememberedData,
  lookUpBuyer,
  requestRememberedCode,
  sendBilling,
  verifyRememberedCode,
} from "#src/portal-api.js";

/** Ley 1581: the version and link are stored with each consent. */
export const PRIVACY_POLICY = {
  version: "2026-01",
  link: "/politica-de-datos",
} as const;

const DOCUMENT_TYPES = [
  { value: "13", label: "Cédula de ciudadanía" },
  { value: "31", label: "NIT" },
  { value: "22", label: "Cédula de extranjería" },
] as const;

const PERSON_TYPES = [
  { value: "natural", label: "Persona natural" },
  { value: "juridica", label: "Persona jurídica" },
] as const;

const EMPTY_BILLING: PortalBilling = {
  documentType: "13",
  documentNumber: "",
  personType: "natural",
  name: "",
  email: "",
  municipalityCode: "",
};

type Notice =
  | { kind: "none" }
  | { kind: "sending" }
  | { kind: "stored" }
  | { kind: "deleted" }
  | { kind: "not_stored" }
  | { kind: "offline" };

type CodeStep = "idle" | "requested" | "rejected";

function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-base font-semibold text-ink">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-12 rounded-xl border-2 border-border bg-surface-raised px-4 text-body text-ink focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        {children}
      </select>
    </div>
  );
}

function CheckField({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-12 items-start gap-3 text-body text-ink">
      <input
        type="checkbox"
        className="mt-1 size-5"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function BillingDataScreen({ token }: { token: string }) {
  const [billing, setBilling] = useState<PortalBilling>(EMPTY_BILLING);
  const [accepted, setAccepted] = useState(false);
  const [remember, setRemember] = useState(false);
  const [masks, setMasks] = useState<BuyerMasks | null>(null);
  const [documentError, setDocumentError] = useState(false);
  const [notice, setNotice] = useState<Notice>({ kind: "none" });
  const [codeStep, setCodeStep] = useState<CodeStep>("idle");
  const [code, setCode] = useState("");

  const holder = {
    token,
    documentType: billing.documentType,
    documentNumber: billing.documentNumber.trim(),
  };
  const update = (field: keyof PortalBilling) => (value: string) => {
    setBilling((current) => ({ ...current, [field]: value }));
  };

  async function lookUp() {
    setMasks(null);

    if (holder.documentNumber.length === 0) {
      return;
    }

    setMasks(await lookUpBuyer(holder));
  }

  async function askForCode() {
    if (holder.documentNumber.length === 0) {
      setDocumentError(true);
      return;
    }

    setCode("");
    setCodeStep((await requestRememberedCode(holder)) ? "requested" : "idle");
  }

  async function confirmCode() {
    const typed = code;

    setCode("");
    const remembered = await verifyRememberedCode(holder, typed);

    if (remembered === null) {
      setCodeStep("rejected");
      return;
    }

    setBilling(remembered);
    setMasks(null);
    setCodeStep("idle");
  }

  async function deleteRemembered() {
    const typed = code;

    setCode("");

    if (!(await deleteRememberedData(holder, typed))) {
      setCodeStep("rejected");
      return;
    }

    setCodeStep("idle");
    setNotice({ kind: "deleted" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!accepted) {
      return;
    }

    setDocumentError(false);
    setNotice({ kind: "sending" });
    const outcome = await sendBilling({
      ...billing,
      ...holder,
      consent: {
        accepted,
        policyVersion: PRIVACY_POLICY.version,
        policyLink: PRIVACY_POLICY.link,
      },
      remember,
    });

    if (outcome === "stored") {
      setNotice({ kind: "stored" });
      return;
    }

    if (outcome === "field_error") {
      setDocumentError(true);
      setNotice({ kind: "none" });
      return;
    }

    setNotice({ kind: outcome === null ? "offline" : "not_stored" });
  }

  const codeOpen = codeStep !== "idle";

  return (
    <main className="mx-auto grid min-h-svh max-w-lg content-start gap-6 px-4 py-8">
      <header className="grid gap-1">
        <p className="font-mono text-xs tracking-wide text-ink-muted uppercase">
          Precuenta
        </p>
        <h1 className="font-display text-title">Factura a tu nombre</h1>
      </header>

      <form className="grid gap-4" onSubmit={submit} noValidate>
        <SelectField
          label="Tipo de documento"
          value={billing.documentType}
          onChange={update("documentType")}
        >
          {DOCUMENT_TYPES.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </SelectField>
        <Field
          label="Número de documento"
          inputMode="numeric"
          autoComplete="off"
          value={billing.documentNumber}
          error={
            documentError
              ? "Revisa el número; si es NIT, el dígito de verificación."
              : undefined
          }
          hint={masks ? `¿Eres ${masks.name}? (${masks.email})` : undefined}
          onChange={(event) => {
            setDocumentError(false);
            update("documentNumber")(event.target.value);
          }}
          onBlur={() => void lookUp()}
        />

        <section className="grid gap-3 rounded-xl border-2 border-border p-4">
          {codeOpen ? (
            <>
              <p className="text-body text-ink">
                Te enviamos un código al contacto que registraste.
              </p>
              <Field
                label="Código de un solo uso"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
              {codeStep === "rejected" ? (
                <p role="alert" className="text-danger">
                  El código no es válido o ya venció. Pide uno nuevo o escribe
                  tus datos.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => void confirmCode()}
                  disabled={!/^\d{6}$/.test(code)}
                >
                  Confirmar código
                </Button>
                <Button variant="secondary" onClick={() => void askForCode()}>
                  Enviar otro código
                </Button>
                <Button
                  variant="danger"
                  onClick={() => void deleteRemembered()}
                  disabled={!/^\d{6}$/.test(code)}
                >
                  Borrar mis datos guardados
                </Button>
              </div>
            </>
          ) : (
            <Button variant="secondary" onClick={() => void askForCode()}>
              Usar mis datos guardados
            </Button>
          )}
        </section>

        <SelectField
          label="Tipo de persona"
          value={billing.personType}
          onChange={update("personType")}
        >
          {PERSON_TYPES.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </SelectField>
        <Field
          label="Nombre o razón social"
          autoComplete="name"
          value={billing.name}
          onChange={(event) => update("name")(event.target.value)}
        />
        <Field
          label="Correo"
          type="email"
          autoComplete="email"
          value={billing.email}
          onChange={(event) => update("email")(event.target.value)}
        />
        <Field
          label="Código DANE del municipio"
          inputMode="numeric"
          autoComplete="off"
          hint="Bogotá es 11001."
          value={billing.municipalityCode}
          onChange={(event) => update("municipalityCode")(event.target.value)}
        />

        <CheckField
          checked={accepted}
          onChange={setAccepted}
          label={
            <>
              Acepto la política de tratamiento de datos (
              <a className="underline" href={PRIVACY_POLICY.link}>
                leer
              </a>
              )
            </>
          }
        />
        <CheckField
          checked={remember}
          onChange={setRemember}
          label="Recordar mis datos en este restaurante"
        />

        <Button type="submit" disabled={!accepted || notice.kind === "sending"}>
          Enviar datos
        </Button>
      </form>

      {notice.kind === "stored" ? (
        <p role="status">Datos enviados. La caja ya los tiene.</p>
      ) : null}
      {notice.kind === "deleted" ? (
        <p role="status">
          Borramos tus datos guardados. Las facturas ya emitidas se conservan.
        </p>
      ) : null}
      {notice.kind === "not_stored" ? (
        <p role="alert">
          No pudimos guardar tus datos. Revisa el municipio y vuelve a intentar.
        </p>
      ) : null}
      {notice.kind === "offline" ? (
        <p role="alert">
          No hay conexión con el restaurante. Tus datos no se enviaron.
        </p>
      ) : null}
    </main>
  );
}
