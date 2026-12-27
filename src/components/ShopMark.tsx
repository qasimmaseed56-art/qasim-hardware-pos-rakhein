import { Icon } from "./Icon";

/** The shop's logo in a small square, or the store sign while there is no logo. */
export default function ShopMark({ logo, className, icon }: { logo: string | null; className: string; icon: string }) {
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden ${logo ? "bg-white" : "bg-brand-600 text-white"} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small picture from this PC */}
      {logo ? <img src={logo} alt="" className="max-h-full max-w-full object-contain p-0.5" /> : <Icon name="store" className={icon} />}
    </span>
  );
}
