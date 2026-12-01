import { Field, Select } from "@/components/ui";
import type { ServiceAreaRow } from "@/lib/dal/service-areas";

/**
 * Optional service-area picker for programs and seasons (posts as `serviceAreaId`; "" clears it).
 * `areas` are the ACTIVE areas; a record's current area that has since been deactivated is kept as
 * an option so saving an unrelated edit does not silently change it.
 */
export function ServiceAreaSelect({
  areas,
  value,
  currentName,
  onChange,
  hint,
  className,
}: {
  areas: ServiceAreaRow[];
  /** Controlled value when `onChange` is given, otherwise the initial value. */
  value: string | null;
  /** Name of the record's current area (shown if that area is no longer active). */
  currentName?: string | null;
  onChange?: (v: string) => void;
  hint?: string;
  className?: string;
}) {
  const current = value ?? "";
  const missing = current && !areas.some((a) => a.id === current);
  return (
    <Field
      label="Service area (optional)"
      hint={hint ?? "Used to target marketing email to families who follow this area."}
      className={className}
    >
      <Select
        name="serviceAreaId"
        {...(onChange ? { value: current, onChange: (e) => onChange(e.target.value) } : { defaultValue: current })}
      >
        <option value="">Anywhere / org-wide</option>
        {missing ? <option value={current}>{currentName ?? "Current area"} (inactive)</option> : null}
        {areas.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}
