import { useRef } from 'react'

export function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  testId,
  helpId,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel: string
  testId?: string
  helpId?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="search-field">
      <input
        ref={input}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-testid={testId}
        data-help={helpId}
      />
      {value.length > 0 ? (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search"
          data-testid={testId ? `${testId}-clear` : undefined}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
        >
          ×
        </button>
      ) : null}
    </div>
  )
}
