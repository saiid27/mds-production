import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight, BookOpen, Boxes, Building2, Calculator, CheckCircle2, FileBarChart, Globe2, Landmark, Lock, Package,
  Receipt, ShieldCheck, ShoppingCart, Sparkles, Store, Users,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { FeatureGrid, Section, SectionHeading } from './marketing-ui'
import { useTList } from './use-t-list'
import { PricingCards } from './pricing-page'
import { FaqList } from './content-pages'

/** Illustrative product preview — deliberately contains no figures. */
function DashboardPreview() {
  const { t } = useTranslation()
  const bars = [38, 52, 45, 61, 57, 70, 66, 78, 72, 84, 80, 90]
  return (
    <div className="relative rounded-xl border bg-card p-3 shadow-2xl shadow-navy/10 sm:p-4" aria-label={t('marketing:hero.preview_label')} role="img">
      <div className="mb-3 flex items-center gap-1.5">
        <span className="size-2.5 rounded-full bg-destructive/60" />
        <span className="size-2.5 rounded-full bg-warning/70" />
        <span className="size-2.5 rounded-full bg-success/70" />
        <span className="ms-auto rounded bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">{t('marketing:hero.preview_badge')}</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-md border p-2">
            <div className="h-1.5 w-10 rounded bg-muted" />
            <div className="mt-2 h-3 w-14 rounded bg-primary/20 dark:bg-secondary/30" />
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <div className="col-span-2 flex h-36 items-end gap-1.5 rounded-md border p-3">
          {bars.map((h, i) => (
            <div key={i} className="flex-1 rounded-t bg-secondary/80" style={{ height: `${h}%` }} />
          ))}
        </div>
        <div className="flex flex-col gap-1.5 rounded-md border p-3">
          {[80, 64, 52, 40, 28].map((w) => (
            <div key={w} className="h-2 rounded bg-primary/15 dark:bg-secondary/25" style={{ width: `${w}%` }} />
          ))}
        </div>
      </div>
    </div>
  )
}

export function HomePage() {
  const { t } = useTranslation()
  const accounting = useTList<{ title: string; text: string }>('marketing:home.accounting.items')
  const commerce = useTList<{ title: string; text: string }>('marketing:home.commerce.items')
  const business = useTList<{ title: string; text: string }>('marketing:home.business.items')
  const security = useTList<string>('marketing:home.security.items')
  const industries = useTList<{ key: string; title: string }>('marketing:industries.list')

  return (
    <>
      <section className="overflow-hidden bg-gradient-to-b from-card to-background px-4 pb-16 pt-14 sm:px-6 sm:pt-20">
        <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2">
          <div>
            <Badge variant="success" className="mb-4">{t('marketing:hero.badge')}</Badge>
            <h1 className="text-4xl font-bold leading-tight tracking-tight text-navy sm:text-5xl dark:text-white">
              {t('marketing:hero.title')}
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted-foreground">{t('marketing:hero.subtitle')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" variant="secondary">
                <Link to="/register">{t('marketing:cta.start')} <ArrowRight className="rtl:rotate-180" /></Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/features">{t('marketing:cta.explore')}</Link>
              </Button>
            </div>
            <ul className="mt-8 grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
              {useTList<string>('marketing:hero.points').map((p) => (
                <li key={p} className="flex items-center gap-2"><CheckCircle2 className="size-4 text-secondary" /> {p}</li>
              ))}
            </ul>
          </div>
          <DashboardPreview />
        </div>
      </section>

      <Section>
        <SectionHeading eyebrow={t('marketing:home.intro.eyebrow')} title={t('marketing:home.intro.title')} subtitle={t('marketing:home.intro.subtitle')} />
        <SectionHeading eyebrow={t('marketing:home.accounting.eyebrow')} title={t('marketing:home.accounting.title')} />
        <FeatureGrid items={accounting} icons={[BookOpen, Calculator, FileBarChart, Landmark, Globe2, Lock]} />
      </Section>

      <Section className="bg-card">
        <SectionHeading eyebrow={t('marketing:home.commerce.eyebrow')} title={t('marketing:home.commerce.title')} />
        <FeatureGrid items={commerce} icons={[ShoppingCart, Package, Store, Boxes, Receipt, Users]} />
      </Section>

      <Section>
        <SectionHeading eyebrow={t('marketing:home.business.eyebrow')} title={t('marketing:home.business.title')} />
        <FeatureGrid items={business} icons={[Users, Building2, FileBarChart]} />
      </Section>

      <Section className="bg-card">
        <SectionHeading eyebrow={t('marketing:industries.eyebrow')} title={t('marketing:industries.title')} subtitle={t('marketing:industries.subtitle')} />
        <div className="flex flex-wrap justify-center gap-2">
          {industries.map((i) => (
            <span key={i.key} className="rounded-full border bg-background px-4 py-2 text-sm">{i.title}</span>
          ))}
        </div>
      </Section>

      <Section>
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div className="rounded-xl border bg-gradient-to-br from-navy to-[#0c3b4f] p-8 text-white">
            <Sparkles className="mb-4 size-8 text-emerald" />
            <h2 className="text-2xl font-bold">{t('marketing:home.ai.title')}</h2>
            <p className="mt-3 text-slate-300">{t('marketing:home.ai.text')}</p>
            <p className="mt-4 text-xs text-slate-400">{t('marketing:home.ai.note')}</p>
          </div>
          <div>
            <ShieldCheck className="mb-3 size-8 text-secondary" />
            <h2 className="text-2xl font-bold">{t('marketing:home.security.title')}</h2>
            <ul className="mt-4 space-y-2">
              {security.map((s) => (
                <li key={s} className="flex gap-2 text-sm text-muted-foreground"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-secondary" /> {s}</li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      <Section className="bg-card">
        <SectionHeading eyebrow={t('marketing:pricing.eyebrow')} title={t('marketing:pricing.title')} subtitle={t('marketing:pricing.provisional')} />
        <PricingCards />
      </Section>

      <Section>
        <SectionHeading title={t('marketing:faq.title')} />
        <div className="mx-auto max-w-3xl"><FaqList limit={5} /></div>
      </Section>

      <section className="bg-navy px-4 py-16 text-center text-white sm:px-6">
        <h2 className="text-2xl font-bold sm:text-3xl">{t('marketing:cta.title')}</h2>
        <p className="mx-auto mt-3 max-w-xl text-slate-300">{t('marketing:cta.subtitle')}</p>
        <Button asChild size="lg" variant="secondary" className="mt-6">
          <Link to="/register">{t('marketing:cta.start')}</Link>
        </Button>
      </section>
    </>
  )
}
