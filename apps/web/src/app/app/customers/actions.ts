"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  checkImport,
  displayNameFor,
  isContactPref,
  isEmail,
  isImportField,
  isPropertyType,
  normalizePhoneUS,
  normalizeRegion,
  normalizeZip,
  parseCsv,
  type ImportMapping,
} from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { field, type FormState } from "@/lib/form";
import { entryCodesEnabled, openFromStorage, sealForStorage } from "@/lib/entry-code.server";
import { MAX_ENTRY_CODE_LENGTH } from "@/lib/entry-code";

/** Which archive message to show: repeating visits are ended first, then upcoming jobs are cancelled. */
function archiveNote(message: string | undefined): string {
  return message?.startsWith("End the repeating visits first") ? "schedules" : "open_jobs";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: string) => (UUID.test(v) ? v : null);

export type Duplicate = { id: string; display_name: string; matched_on: string };
export type CustomerFormState = FormState & { duplicates?: Duplicate[] };

type Contact = {
  kind: "individual" | "company";
  display_name: string;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  email: string | null;
  phone_e164: string | null;
  contact_pref: string;
  notes: string | null;
};

function readContact(fields: Record<string, string>): Contact | string {
  const kind = fields.kind === "company" ? "company" : "individual";
  const display = displayNameFor({
    kind,
    first: fields.first_name,
    last: fields.last_name,
    company: fields.company_name,
  });
  if (!display) return kind === "company" ? "Enter the company name" : "Enter a first or last name";
  if (display.length > 200) return "That name is too long";
  if ((fields.first_name ?? "").length > 100 || (fields.last_name ?? "").length > 100) return "That name is too long";
  const email = fields.email ? fields.email.toLowerCase() : null;
  if (email && !isEmail(email)) return "That email address doesn't look right";
  const phone = fields.phone ? normalizePhoneUS(fields.phone) : null;
  if (fields.phone && !phone) return "Enter a US phone number with area code, like (713) 555-0100";
  if (!email && !phone) return "Add an email or a phone number so you can reach them";
  if (!isContactPref(fields.contact_pref ?? "")) return "Choose how they like to be contacted";
  if ((fields.notes ?? "").length > 4000) return "Keep notes under 4000 characters";
  return {
    kind,
    display_name: display,
    first_name: kind === "individual" ? fields.first_name || null : null,
    last_name: kind === "individual" ? fields.last_name || null : null,
    company_name: kind === "company" || fields.company_name ? fields.company_name || null : null,
    email,
    phone_e164: phone,
    contact_pref: fields.contact_pref!,
    notes: fields.notes || null,
  };
}

type Address = {
  label: string | null;
  property_type: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string;
  access_instructions: string | null;
  notes: string | null;
};

function readAddress(fields: Record<string, string>): Address | string {
  if (!fields.line1) return "Enter the street address";
  if (!fields.city) return "Enter the city";
  const zip = normalizeZip(fields.postal_code ?? "");
  if (!zip) return "Enter a 5-digit ZIP code";
  if (!isPropertyType(fields.property_type ?? "")) return "Choose the kind of property";
  if (fields.line1.length > 200 || (fields.line2 ?? "").length > 200 || fields.city.length > 100)
    return "That address is too long";
  if ((fields.access_instructions ?? "").length > 2000) return "Keep access notes under 2000 characters";
  if ((fields.property_notes ?? "").length > 4000) return "Keep property notes under 4000 characters";
  if ((fields.label ?? "").length > 100) return "Keep the property name under 100 characters";
  return {
    label: fields.label || null,
    property_type: fields.property_type!,
    line1: fields.line1,
    line2: fields.line2 || null,
    city: fields.city,
    region: normalizeRegion(fields.region ?? "") || null,
    postal_code: zip,
    access_instructions: fields.access_instructions || null,
    notes: fields.property_notes || null,
  };
}

const CONTACT_FIELDS = [
  "id",
  "kind",
  "first_name",
  "last_name",
  "company_name",
  "email",
  "phone",
  "contact_pref",
  "notes",
];
const ADDRESS_FIELDS = [
  "label",
  "property_type",
  "line1",
  "line2",
  "city",
  "region",
  "postal_code",
  "access_instructions",
  "property_notes",
];

function collect(form: FormData, names: string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, field(form, n)]));
}

async function saveEntryCode(
  supabase: Awaited<ReturnType<typeof requirePermission>>["supabase"],
  propertyId: string,
  code: string,
  remove: boolean,
): Promise<string | null> {
  if (remove) {
    const { error } = await supabase.rpc("set_entry_code", {
      p_property_id: propertyId,
      p_ciphertext: "",
      p_key_version: 1,
    });
    return error ? "The entry code could not be removed" : null;
  }
  if (!code) return null;
  if (code.length > MAX_ENTRY_CODE_LENGTH) return `Keep the entry code under ${MAX_ENTRY_CODE_LENGTH} characters`;
  if (!entryCodesEnabled()) return "Entry codes are turned off on this server, so the code was not saved";
  const sealed = sealForStorage(code, propertyId);
  const { error } = await supabase.rpc("set_entry_code", {
    p_property_id: propertyId,
    p_ciphertext: sealed.ciphertext,
    p_key_version: sealed.keyVersion,
  });
  return error ? "The entry code could not be saved" : null;
}

// Customers -------------------------------------------------------------------------------------

export async function createCustomer(_: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { supabase, current, userId } = await requirePermission("customers.write");
  const fields: Record<string, string> = {
    ...collect(form, CONTACT_FIELDS),
    ...collect(form, ADDRESS_FIELDS),
    entry_code: "",
  };
  const contact = readContact(fields);
  if (typeof contact === "string") return { error: contact, fields };

  const withAddress = Boolean(fields.line1 || fields.city || fields.postal_code);
  const address = withAddress ? readAddress(fields) : null;
  if (typeof address === "string") return { error: address, fields };
  const code = field(form, "entry_code");

  if (form.get("save_anyway") !== "on") {
    const { data: dups } = await supabase.rpc("find_customer_duplicates", {
      p_business_id: current.id,
      p_email: contact.email,
      p_phone_e164: contact.phone_e164,
      p_line1: address?.line1 ?? null,
      p_postal_code: address?.postal_code ?? null,
    });
    if (dups && dups.length > 0) return { duplicates: dups as Duplicate[], fields };
  }

  const { data: created, error } = await supabase
    .from("customers")
    .insert({ business_id: current.id, created_by: userId, ...contact })
    .select("id")
    .single();
  if (error || !created) return { error: "The customer could not be saved. Please try again.", fields };

  if (address) {
    const { data: prop, error: propError } = await supabase
      .from("properties")
      .insert({ business_id: current.id, customer_id: created.id, created_by: userId, ...address })
      .select("id")
      .single();
    if (propError || !prop) redirect(`/app/customers/${created.id}?note=address`);
    const codeError = await saveEntryCode(supabase, prop.id, code, false);
    if (codeError) redirect(`/app/customers/${created.id}?note=code`);
  }
  revalidatePath("/app/customers");
  redirect(`/app/customers/${created.id}?saved=1`);
}

export async function updateCustomer(_: CustomerFormState, form: FormData): Promise<CustomerFormState> {
  const { supabase, current } = await requirePermission("customers.write");
  const fields = collect(form, CONTACT_FIELDS);
  const customerId = id(fields.id!);
  if (!customerId) return { error: "Customer not found", fields };
  const contact = readContact(fields);
  if (typeof contact === "string") return { error: contact, fields };

  if (form.get("save_anyway") !== "on") {
    const { data: dups } = await supabase.rpc("find_customer_duplicates", {
      p_business_id: current.id,
      p_email: contact.email,
      p_phone_e164: contact.phone_e164,
      p_line1: null,
      p_postal_code: null,
      p_exclude_id: customerId,
    });
    if (dups && dups.length > 0) return { duplicates: dups as Duplicate[], fields };
  }

  const { data, error } = await supabase
    .from("customers")
    .update(contact)
    .eq("id", customerId)
    .eq("business_id", current.id)
    .select("id");
  if (error || !data?.length) return { error: "The changes could not be saved. Please try again.", fields };
  revalidatePath("/app/customers");
  redirect(`/app/customers/${customerId}?saved=1`);
}

export async function setCustomerStatus(form: FormData) {
  const { supabase, current } = await requirePermission("customers.write");
  const customerId = id(field(form, "id"));
  const status = field(form, "status") === "archived" ? "archived" : "active";
  if (!customerId) return;
  const { error } = await supabase
    .from("customers")
    .update({ status })
    .eq("id", customerId)
    .eq("business_id", current.id);
  revalidatePath("/app/customers");
  // The database refuses to archive someone with repeating visits or upcoming jobs, so none are left behind.
  redirect(`/app/customers/${customerId}${error ? `?note=${archiveNote(error.message)}` : ""}`);
}

// Properties ----------------------------------------------------------------------------------------

export async function saveProperty(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, current, userId } = await requirePermission("customers.write");
  const fields: Record<string, string> = {
    ...collect(form, ["id", "customer_id", "preferred_membership_id", ...ADDRESS_FIELDS]),
    entry_code: "",
  };
  const address = readAddress(fields);
  if (typeof address === "string") return { error: address, fields };
  const preferred = id(fields.preferred_membership_id!);
  const row = { ...address, preferred_membership_id: preferred };
  const code = field(form, "entry_code");
  const removeCode = form.get("remove_entry_code") === "on";

  let propertyId = id(fields.id!);
  let customerId = id(fields.customer_id!);
  if (propertyId) {
    const { data, error } = await supabase
      .from("properties")
      .update(row)
      .eq("id", propertyId)
      .eq("business_id", current.id)
      .select("customer_id");
    if (error || !data?.length) return { error: "The property could not be saved. Please try again.", fields };
    customerId = data[0]!.customer_id as string;
  } else {
    if (!customerId) return { error: "Customer not found", fields };
    const { data, error } = await supabase
      .from("properties")
      .insert({ business_id: current.id, customer_id: customerId, created_by: userId, ...row })
      .select("id")
      .single();
    if (error || !data) {
      return {
        error:
          error?.code === "23514"
            ? "This customer is archived. Bring them back before adding a property."
            : "The property could not be saved. Please try again.",
        fields,
      };
    }
    propertyId = data.id as string;
  }

  const codeError = await saveEntryCode(supabase, propertyId, code, removeCode);
  if (codeError)
    return { error: `The address was saved, but ${codeError.charAt(0).toLowerCase()}${codeError.slice(1)}.`, fields };
  revalidatePath(`/app/customers/${customerId}`);
  redirect(`/app/properties/${propertyId}?saved=1`);
}

export async function setPropertyStatus(form: FormData) {
  const { supabase, current } = await requirePermission("customers.write");
  const propertyId = id(field(form, "id"));
  const status = field(form, "status") === "archived" ? "archived" : "active";
  if (!propertyId) return;
  const { error } = await supabase
    .from("properties")
    .update({ status })
    .eq("id", propertyId)
    .eq("business_id", current.id);
  revalidatePath(`/app/properties/${propertyId}`);
  redirect(`/app/properties/${propertyId}${error ? `?note=${archiveNote(error.message)}` : ""}`);
}

export type RevealState = { code?: string; error?: string };

/** Unscrambles one entry code for someone allowed to see it. The database logs every view. */
export async function revealEntryCode(_: RevealState, form: FormData): Promise<RevealState> {
  const { supabase } = await requirePermission("secrets.read");
  const propertyId = id(field(form, "id"));
  if (!propertyId) return { error: "Property not found" };
  const { data, error } = await supabase.rpc("read_entry_code", { p_property_id: propertyId });
  if (error) return { error: "You can't see this entry code" };
  const row = (data as { ciphertext: string; key_version: number }[] | null)?.[0];
  if (!row) return { error: "No entry code is saved" };
  try {
    return { code: openFromStorage(row.ciphertext, row.key_version, propertyId) };
  } catch {
    return { error: "The entry code could not be opened. Please save it again." };
  }
}

// Import ------------------------------------------------------------------------------------------

export async function checkCustomerFile(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, current, userId } = await requirePermission("customers.write");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file to upload" };
  if (file.size > MAX_IMPORT_BYTES) return { error: "That file is over 2 MB. Split it into smaller files." };

  const rows = parseCsv(await file.text());
  if (rows.length < 2) return { error: "The file needs a header row and at least one customer" };
  const [header, ...body] = rows;
  if (body.length > MAX_IMPORT_ROWS) return { error: `Up to ${MAX_IMPORT_ROWS} customers at a time, please` };

  const mapping: ImportMapping = {};
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("map_") || typeof value !== "string" || value === "") continue;
    const target = value;
    const column = Number(key.slice(4));
    if (!isImportField(target) || !Number.isInteger(column) || column < 0 || column >= header!.length) continue;
    if (mapping[target] !== undefined) return { error: "Two columns are set to the same thing. Pick each one once." };
    mapping[target] = column;
  }
  const hasName = ["full_name", "first_name", "last_name", "company_name"].some(
    (k) => mapping[k as keyof ImportMapping] !== undefined,
  );
  if (!hasName) return { error: "Pick which column holds the customer's name" };
  if (mapping.email === undefined && mapping.phone === undefined)
    return { error: "Pick which column holds the email or the phone number" };

  const result = checkImport(body, mapping);
  const { data, error } = await supabase
    .from("imports")
    .insert({
      business_id: current.id,
      file_name: file.name.slice(0, 200),
      mapping,
      rows: result.good,
      errors: result.errors,
      total_rows: body.length,
      created_by: userId,
    })
    .select("id")
    .single();
  if (error || !data) return { error: "The file could not be checked. Please try again." };
  redirect(`/app/customers/import/${data.id}`);
}

export async function runImport(form: FormData) {
  const { supabase } = await requirePermission("customers.write");
  const importId = id(field(form, "id"));
  if (!importId) return;
  await supabase.rpc("run_customer_import", { p_import_id: importId });
  revalidatePath("/app/customers");
  redirect(`/app/customers/import/${importId}`);
}

export async function discardImport(form: FormData) {
  const { supabase, current } = await requirePermission("customers.write");
  const importId = id(field(form, "id"));
  if (importId) await supabase.from("imports").delete().eq("id", importId).eq("business_id", current.id);
  redirect("/app/customers/import");
}
