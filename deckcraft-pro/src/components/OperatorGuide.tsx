import { operatorGuideBody, operatorGuideCss } from '../lib/operatorGuide'

export function OperatorGuide() {
  return (
    <div
      className="operator-guide-root"
      data-testid="operator-guide-root"
      dangerouslySetInnerHTML={{ __html: `<style>${operatorGuideCss()}</style>${operatorGuideBody()}` }}
    />
  )
}
