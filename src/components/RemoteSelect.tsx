import { useEffect, useRef, useState } from "react";
import { Select, Spin, Typography } from "antd";

export interface RemoteOption { value: string; label: string }
interface Props {
  id?: string;
  value?: string;
  onChange?: (value: string) => void;
  selected?: RemoteOption;
  placeholder: string;
  emptyText: string;
  loadOptions: (search: string, signal: AbortSignal) => Promise<RemoteOption[]>;
}
export default function RemoteSelect({ id, value, onChange, selected, placeholder, emptyText, loadOptions }: Props) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<RemoteOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const labels = useRef(new Map<string, RemoteOption>());
  if (selected) labels.current.set(selected.value, selected);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true); setError(null);
      void loadOptions(query, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        result.forEach((option) => labels.current.set(option.value, option));
        setOptions(result);
      }).catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load directory.");
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [loadOptions, query]);
  const current = value ? labels.current.get(value) : undefined;
  const choices = current && !options.some((option) => option.value === current.value) ? [current, ...options] : options;
  return <>
    <Select id={id} value={value} onChange={onChange} showSearch filterOption={false}
      onSearch={(search) => setQuery(search.slice(0, 100))} loading={loading} placeholder={placeholder}
      notFoundContent={loading ? <Spin size="small" /> : error || emptyText} options={choices} />
    {error && <Typography.Text type="danger">{error}</Typography.Text>}
  </>;
}
