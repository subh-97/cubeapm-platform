import { useMemo } from 'react'
import FilterSelect from '@/components/shared/FilterSelect'
import { mobileFilterOptions } from '@/data/mobile'
import { FILTER_SELECTS, filterOptionsOf, filterText } from './mobileLabels'

/**
 * The six filters over every tab: the release, then what the phone was. Each
 * picks one value; a link's "not" and "any of" are shown as they read and kept
 * until something else is picked. `onChange` takes a state patch.
 */
export default function MobileFilters({ sv, filters, onChange, onClear }) {
  const options = useMemo(() => mobileFilterOptions(), [])
  const only = field => filters.filter(f => f.field !== field)
  return (
    <div className="subtab-filters mob-filters">
      <FilterSelect
        label="Release" value={sv} options={options.release} placeholder="All" clearLabel="All"
        onSelect={release => onChange({ sv: release })}
      />
      {FILTER_SELECTS.map((select) => {
        const { words, valueOf } = filterOptionsOf(select, options)
        return (
          <FilterSelect
            key={select.field}
            label={select.label}
            value={filterText(select, filters, options)}
            options={words}
            placeholder="All"
            clearLabel="All"
            onSelect={word => onChange({
              filters: word ? [...only(select.field), { field: select.field, operator: '=', values: [valueOf(word)] }] : only(select.field),
            })}
          />
        )
      })}
      {(sv || filters.length > 0) && <button type="button" className="logs-filters-clear mob-clear" onClick={onClear}>Clear filters</button>}
    </div>
  )
}
