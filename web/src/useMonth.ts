import { useEffect, useState } from "react";
import { today } from "@/lib/day";

type Answer<T> = Promise<T | "loggedOut" | "failed">;

// The month that the link to a screen named, as in #workers/2026-11. A month to come is not one.
export function monthInAddress(): string | null {
  const month = /\/(20\d\d-(?:0[1-9]|1[0-2]))$/.exec(location.hash)?.[1];
  return month && month <= today().slice(0, 7) ? month : null;
}

// The month a screen shows, what the server says about it, and a setting beside it that is not about
// the month. The fetch functions must stay the same between renders.
export function useMonth<Data, Setting = never>(
  fetchData: (month: string, signal: AbortSignal) => Answer<Data>,
  onLoginEnded: () => void,
  fetchSetting?: (signal: AbortSignal) => Answer<Setting>,
) {
  const thisMonth = today().slice(0, 7);
  const [month, setMonth] = useState(() => monthInAddress() ?? thisMonth);
  const [data, setData] = useState<Data | "loading" | "failed">("loading");
  // Not about the month, so it stays while another month loads.
  const [setting, setSetting] = useState<Setting | null>(null);
  // The last try to load each one failed, so what is shown of it may be old.
  const [dataFailed, setDataFailed] = useState(false);
  const [settingFailed, setSettingFailed] = useState(false);
  // A change was sent, and the numbers from after it have not arrived.
  const [updating, setUpdating] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([fetchData(month, signal), fetchSetting?.(signal) ?? null]).then(
      ([nextData, nextSetting]) => {
        if (signal.aborted) return;
        if (nextData === "loggedOut" || nextSetting === "loggedOut") {
          onLoginEnded();
          return;
        }
        // Once both have answered, one that failed does not hold back the other.
        if (nextData !== "failed") setData(() => nextData);
        else setData((previous) => (previous === "loading" ? "failed" : previous));
        if (nextSetting !== "failed") setSetting(() => nextSetting);
        setDataFailed(nextData === "failed");
        setSettingFailed(nextSetting === "failed");
        setUpdating(false);
      },
    );
    return () => controller.abort();
    // onLoginEnded changes on every render of App, and must not fetch again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, attempt]);

  const reload = () => setAttempt((previous) => previous + 1);

  return {
    thisMonth,
    month,
    changeMonth: (next: string) => {
      setMonth(next);
      setData("loading");
    },
    data,
    dataFailed,
    setting,
    settingFailed,
    updating,
    reload,
    // For a month that could not be loaded at all.
    retry: () => {
      setData("loading");
      reload();
    },
    // After something was sent that may have changed the numbers.
    changed: () => {
      setUpdating(true);
      reload();
    },
  };
}
