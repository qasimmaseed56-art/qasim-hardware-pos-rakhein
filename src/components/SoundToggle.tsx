"use client";

import { useSyncExternalStore } from "react";
import { playSound, setSoundOn, soundOn, subscribeSound } from "@/lib/sound";
import { useT } from "./I18n";
import { Icon } from "./Icon";

/** Sound on / off for this device. */
export default function SoundToggle() {
  const tr = useT();
  const on = useSyncExternalStore(subscribeSound, soundOn, () => true);
  const label = tr(on ? "soundTurnOff" : "soundTurnOn");
  return (
    <button type="button" className="btn-ghost btn-sm !px-2" aria-pressed={on} aria-label={label} title={label} onClick={() => { setSoundOn(!on); if (!on) playSound("add"); }}>
      <Icon name={on ? "sound" : "soundOff"} className="size-4" />
    </button>
  );
}
