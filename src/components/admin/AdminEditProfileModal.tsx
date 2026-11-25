import { resolveAgentDesignation, type AgentDesignation } from "@/lib/agent-designation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAdminModal } from "@/components/admin/useAdminModal";
import { X } from "lucide-react";
import {
  updateUserProfileFields,
  type AdminUserPortalProfile,
} from "@/lib/admin-api";
import { resolveCountyForZip, US_STATES } from "@/lib/portal-profile";
import { toast } from "sonner";

interface FormState {
  agentDesignation: string;
  firstName: string;
  lastName: string;
  addressLine1: string;
  addressCity: string;
  addressState: string;
  addressZip: string;
  npn: string;
  eoPolicyNumber: string;
  stateLicenseNumbers: string;
}

function toFormState(profile: AdminUserPortalProfile | null, designation: AgentDesignation): FormState {
  return {
    agentDesignation: designation,
    firstName: profile?.firstName ?? "",
    lastName: profile?.lastName ?? "",
    addressLine1: profile?.addressLine1 ?? "",
    addressCity: profile?.addressCity ?? "",
    addressState: profile?.addressState ?? "",
    addressZip: profile?.addressZip ?? "",
    npn: profile?.npn ?? "",
    eoPolicyNumber: profile?.eoPolicyNumber ?? "",
    stateLicenseNumbers: Object.entries(profile?.stateLicenseNumbers ?? {})
      .map(([state, number]) => `${state}: ${number}`)
      .join("\n"),
  };
}

export default function AdminEditProfileModal({
  userId,
  userName,
  profile,
  agentDesignation,
  accessToken,
  onClose,
  onSaved,
}: {
  userId: string;
  userName: string;
  profile: AdminUserPortalProfile | null;
  agentDesignation?: AgentDesignation;
  accessToken: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const initialDesignation = resolveAgentDesignation(agentDesignation ?? profile?.agentDesignation);
  const [form, setForm] = useState<FormState>(() => toFormState(profile, initialDesignation));
  const [cascadeDesignation, setCascadeDesignation] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resolvedCounty, setResolvedCounty] = useState<string | null>(profile?.county ?? null);
  const designationChanged = form.agentDesignation !== initialDesignation;
  const hasProfileFields = Boolean(profile) || Object.entries(form).some(
    ([field, value]) => field !== "agentDesignation" && value.trim() !== "",
  );

  useEffect(() => {
    let cancelled = false;
    void resolveCountyForZip(form.addressZip, profile?.county).then((county) => {
      if (!cancelled) setResolvedCounty(county);
    });
    return () => {
      cancelled = true;
    };
  }, [form.addressZip, profile?.county]);

  const updateField = (key: keyof FormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (hasProfileFields && (!form.firstName.trim() || !form.lastName.trim())) {
      toast.error("First and last name are required.");
      return;
    }

    const stateLicenseNumbers: Record<string, string> = {};
    for (const line of form.stateLicenseNumbers.split("\n").map((value) => value.trim()).filter(Boolean)) {
      const [rawState, ...numberParts] = line.split(":");
      const state = rawState?.trim().toUpperCase() ?? "";
      const number = numberParts.join(":").trim();
      if (!(US_STATES as readonly string[]).includes(state) || !number) {
        toast.error("Enter state licenses as one per line, for example UT: 123456.");
        return;
      }
      stateLicenseNumbers[state] = number;
    }

    setSaving(true);
    try {
      const result = await updateUserProfileFields(accessToken, {
        userId,
        ...(designationChanged ? { cascadeDesignation } : {}),
        fields: {
          ...(designationChanged ? { agentDesignation: resolveAgentDesignation(form.agentDesignation) } : {}),
          ...(hasProfileFields ? {
            firstName: form.firstName,
            lastName: form.lastName,
            addressLine1: form.addressLine1 || null,
            addressCity: form.addressCity || null,
            addressState: form.addressState || null,
            addressZip: form.addressZip || null,
            npn: form.npn || null,
            eoPolicyNumber: form.eoPolicyNumber || null,
            stateLicenseNumbers,
          } : {}),
        },
      });
      toast.success(result.message);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to update profile");
    } finally {
      setSaving(false);
    }
  };

  const modalRef = useRef<HTMLFormElement>(null);
  useAdminModal(modalRef, true, saving ? undefined : onClose);

  return (
    <div className="admin-modal-overlay" role="presentation" onClick={saving ? undefined : onClose}>
      <form
        className="admin-modal admin-edit-profile-modal"
        role="dialog"
        ref={modalRef}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="admin-edit-profile-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="admin-modal-head">
          <div>
            <h2 id="admin-edit-profile-title">Edit profile</h2>
            <p>
              Correct {userName}&apos;s profile and licensing details. All changes are recorded in
              the audit log.
            </p>
          </div>
          <button
            type="button"
            className="admin-modal-close"
            aria-label="Close"
            disabled={saving}
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="admin-edit-profile-grid">
          <div className="admin-field">
            <label htmlFor="admin-agent-designation">Agent designation</label>
            <select id="admin-agent-designation" aria-describedby="admin-agent-designation-help" value={form.agentDesignation} onChange={(event) => updateField("agentDesignation", event.target.value)}>
              <option value="loa">LOA</option>
              <option value="ibo">IBO</option>
            </select>
            <small id="admin-agent-designation-help" className="admin-field-hint">Designation controls which PNCL onboarding steps and forms apply.</small>
            {designationChanged && (
              <>
                <label className="admin-field admin-field-checkbox">
                  <input
                    type="checkbox"
                    checked={cascadeDesignation}
                    disabled={saving}
                    aria-describedby="admin-cascade-designation-help"
                    onChange={(event) => setCascadeDesignation(event.target.checked)}
                  />
                  <span>Apply to the entire downline</span>
                </label>
                <small id="admin-cascade-designation-help" className="admin-field-hint">
                  {cascadeDesignation
                    ? "This overrides existing designations at every level below this agent."
                    : "This saves an individual exception. A future upline change can override it."}
                </small>
              </>
            )}
          </div>
          <label className="admin-field">
            <span>First name</span>
            <input
              type="text"
              value={form.firstName}
              required={hasProfileFields}
              onChange={(event) => updateField("firstName", event.target.value)}
            />
          </label>
          <label className="admin-field">
            <span>Last name</span>
            <input
              type="text"
              value={form.lastName}
              required={hasProfileFields}
              onChange={(event) => updateField("lastName", event.target.value)}
            />
          </label>
          <label className="admin-field">
            <span>Street address</span>
            <input
              type="text"
              value={form.addressLine1}
              onChange={(event) => updateField("addressLine1", event.target.value)}
            />
          </label>
          <label className="admin-field">
            <span>City</span>
            <input
              type="text"
              value={form.addressCity}
              onChange={(event) => updateField("addressCity", event.target.value)}
            />
          </label>
          <label className="admin-field">
            <span>State</span>
            <select
              value={form.addressState}
              onChange={(event) => updateField("addressState", event.target.value)}
            >
              <option value="">Select state</option>
              {US_STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </label>
          <label className="admin-field">
            <span>ZIP</span>
            <input
              type="text"
              inputMode="numeric"
              value={form.addressZip}
              onChange={(event) => updateField("addressZip", event.target.value)}
            />
          </label>
          <div className="admin-field">
            <span>County</span>
            <p className="portal-profile-derived-value">
              {resolvedCounty ??
                (form.addressZip.trim().length === 5
                  ? "County not found for this ZIP code"
                  : "Set a ZIP code to see county")}
            </p>
          </div>
          <label className="admin-field">
            <span>NPN</span>
            <input
              type="text"
              value={form.npn}
              onChange={(event) => updateField("npn", event.target.value)}
            />
          </label>
          <label className="admin-field">
            <span>E&amp;O policy number</span>
            <input
              type="text"
              value={form.eoPolicyNumber}
              onChange={(event) => updateField("eoPolicyNumber", event.target.value)}
            />
          </label>
          <label className="admin-field">
            <span>State license numbers (one per line)</span>
            <textarea
              value={form.stateLicenseNumbers}
              placeholder={"e.g. UT: 123456\nTX: 789012"}
              onChange={(event) => updateField("stateLicenseNumbers", event.target.value)}
            />
          </label>
        </div>

        <div className="admin-form-actions">
          <button type="button" className="admin-secondary-btn" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="admin-primary-btn" disabled={saving || (!hasProfileFields && !designationChanged)}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
