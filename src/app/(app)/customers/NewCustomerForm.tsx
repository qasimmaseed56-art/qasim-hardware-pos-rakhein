"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCustomerAction, updateCustomerAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";
import { useT } from "@/components/I18n";
import { Icon } from "@/components/Icon";

export const CUSTOMER_TYPE_IDS = ["regular", "contractor", "shopkeeper", "walkin"] as const;

type Values = { name: string; phone: string; notes: string; address: string; customerType: string };

/** New customer, or (with `id`) edit an existing customer's details. */
export default function NewCustomerForm({ id, initial, title }: { id?: number; initial?: Values; title?: string }) {
  const [v, setV] = useState<Values>(initial ?? { name: "", phone: "", notes: "", address: "", customerType: "regular" });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const tr = useT();
  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setSaved(false); setV({ ...v, [k]: e.target.value }); };
  return (
    <div className="card space-y-3 self-start">
      <h2 className="section-title">{title ?? tr("newCustomerTitle")}</h2>
      <input className="input" placeholder={tr("name")} value={v.name} onChange={set("name")} />
      <input className="input" placeholder={tr("phone")} value={v.phone} onChange={set("phone")} />
      <input className="input" placeholder={tr("address")} value={v.address} onChange={set("address")} />
      <div>
        <label className="label">{tr("customerType")}</label>
        <select className="input" value={v.customerType} onChange={set("customerType")}>
          {CUSTOMER_TYPE_IDS.map((t) => <option key={t} value={t}>{tr(`ct_${t}`)}</option>)}
        </select>
      </div>
      <input className="input" placeholder={tr("note")} value={v.notes} onChange={set("notes")} />
      <ErrorBox error={error} />
      <button className="btn-primary" disabled={pending} onClick={() => start(async () => {
        setError(null);
        if (id) {
          const r = await updateCustomerAction(id, v);
          if (!r.ok) return setError(r.error);
          setSaved(true);
          router.refresh();
          return;
        }
        const r = await createCustomerAction(v);
        if (!r.ok) return setError(r.error);
        router.push(`/customers/${r.data}`);
      })}>{saved ? <><Icon name="check" className="size-4" />{tr("save")}</> : tr("save")}</button>
    </div>
  );
}
