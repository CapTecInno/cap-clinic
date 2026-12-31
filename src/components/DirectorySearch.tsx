import { Button, Input, Select } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import "./directory-search.css";

interface Props<Field extends string> {
  label: string;
  criteria: readonly { value: Field; label: string }[];
  field: Field | "all";
  query: string;
  placeholder: string;
  onFieldChange: (field: Field | "all") => void;
  onQueryChange: (query: string) => void;
  onClear: () => void;
}

export default function DirectorySearch<Field extends string>({
  label, criteria, field, query, placeholder, onFieldChange, onQueryChange, onClear,
}: Props<Field>) {
  return <div className="directory-search" role="search" aria-label={`${label} search`}>
    <Select<Field | "all"> className="directory-search-field" aria-label={`Search ${label.toLowerCase()} by`}
      value={field} onChange={onFieldChange} options={[{ value: "all", label: "All fields" }, ...criteria]} />
    <Input prefix={<SearchOutlined />} allowClear value={query} aria-label={`Search ${label.toLowerCase()}`}
      placeholder={placeholder} onChange={(event) => onQueryChange(event.target.value)} />
    {(query || field !== "all") && <Button type="text" onClick={onClear}>Clear search</Button>}
  </div>;
}
