import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/states'
import { cn } from '@/lib/utils'
import { PageHero, Section } from './marketing-ui'
import { useTList } from './use-t-list'

interface Plan {
  key: string
  name: string
  price: string
  period: string
  description: string
  features: string[]
  highlighted?: boolean
}

export function PricingCards() {
  const { t } = useTranslation()
  const plans = useTList<Plan>('marketing:pricing.plans')
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {plans.map((p) => (
        <div key={p.key} className={cn('flex flex-col rounded-xl border bg-card p-6', p.highlighted && 'border-secondary ring-2 ring-secondary/30')}>
          <h3 className="font-semibold">{p.name}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
          <p className="mt-4" dir="ltr">
            <span className="text-3xl font-bold tabular">{p.price}</span> <span className="text-sm text-muted-foreground">{p.period}</span>
          </p>
          <ul className="mt-5 flex-1 space-y-2 text-sm">
            {p.features.map((f) => (
              <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-secondary" /> {f}</li>
            ))}
          </ul>
          <Button asChild variant={p.highlighted ? 'secondary' : 'outline'} className="mt-6">
            <Link to="/register">{t('marketing:cta.start')}</Link>
          </Button>
        </div>
      ))}
    </div>
  )
}

export function PricingPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHero title={t('marketing:pricing.title')} subtitle={t('marketing:pricing.subtitle')} />
      <Section>
        <Alert variant="info" className="mb-8">{t('marketing:pricing.provisional')}</Alert>
        <PricingCards />
      </Section>
    </>
  )
}
