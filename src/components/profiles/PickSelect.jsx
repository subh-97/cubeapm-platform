import FilterSelect from '@/components/shared/FilterSelect'

/** FilterSelect over `[{ id, label }]`: it shows the labels and hands back the id. */
export default function PickSelect({ label, options, value, onPick, className = 'prof-select', ...rest }) {
  return (
    <FilterSelect
      label={label}
      className={className}
      options={options.map(o => o.label)}
      value={options.find(o => o.id === value)?.label ?? ''}
      onSelect={said => onPick(options.find(o => o.label === said)?.id ?? '')}
      {...rest}
    />
  )
}
