import { useState } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Mail, MapPin } from 'lucide-react'
import { Alert } from '@/components/ui/states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { env } from '@/lib/env'
import { cn } from '@/lib/utils'
import { FeatureGrid, PageHero, Section, SectionHeading } from './marketing-ui'
import { useTList } from './use-t-list'

type Item = { title: string; text: string }

export function FeaturesPage() {
  const { t } = useTranslation()
  const groups = useTList<{ title: string; items: Item[] }>('marketing:features.groups')
  return (
    <>
      <PageHero title={t('marketing:features.title')} subtitle={t('marketing:features.subtitle')} />
      {groups.map((g, i) => (
        <Section key={g.title} className={cn(i % 2 === 1 && 'bg-card')}>
          <SectionHeading title={g.title} center={false} />
          <FeatureGrid items={g.items} />
        </Section>
      ))}
      <Section>
        <Alert variant="info" title={t('marketing:features.availability_title')}>
          {t('marketing:features.availability_text')} <Link className="underline" to="/help">{t('marketing:nav.help')}</Link>
        </Alert>
      </Section>
    </>
  )
}

export function SolutionsPage() {
  const { t } = useTranslation()
  const items = useTList<Item>('marketing:solutions.items')
  return (
    <>
      <PageHero title={t('marketing:solutions.title')} subtitle={t('marketing:solutions.subtitle')} />
      <Section><FeatureGrid items={items} /></Section>
    </>
  )
}

export function IndustriesPage() {
  const { t } = useTranslation()
  const list = useTList<{ key: string; title: string; text: string }>('marketing:industries.list')
  return (
    <>
      <PageHero title={t('marketing:industries.title')} subtitle={t('marketing:industries.subtitle')} />
      <Section><FeatureGrid items={list} /></Section>
    </>
  )
}

export function AboutPage() {
  const { t } = useTranslation()
  const values = useTList<Item>('marketing:about.values')
  return (
    <>
      <PageHero title={t('marketing:about.title')} subtitle={t('marketing:about.subtitle')} />
      <Section>
        <div className="mx-auto max-w-3xl space-y-4 text-muted-foreground">
          {useTList<string>('marketing:about.paragraphs').map((p) => <p key={p}>{p}</p>)}
        </div>
      </Section>
      <Section className="bg-card"><FeatureGrid items={values} /></Section>
    </>
  )
}

export function ContactPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHero title={t('marketing:contact.title')} subtitle={t('marketing:contact.subtitle')} />
      <Section>
        <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-2">
          <div className="rounded-lg border bg-card p-6">
            <Mail className="mb-3 size-6 text-secondary" />
            <h2 className="font-semibold">{t('marketing:contact.email_title')}</h2>
            {env.contactEmail ? (
              <Button asChild variant="link" className="px-0"><a href={`mailto:${env.contactEmail}`}>{env.contactEmail}</a></Button>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">{t('marketing:contact.email_unconfigured')}</p>
            )}
          </div>
          <div className="rounded-lg border bg-card p-6">
            <MapPin className="mb-3 size-6 text-secondary" />
            <h2 className="font-semibold">{t('marketing:contact.location_title')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('marketing:contact.location_text')}</p>
          </div>
        </div>
      </Section>
    </>
  )
}

export function FaqList({ limit }: { limit?: number }) {
  const items = useTList<{ q: string; a: string }>('marketing:faq.items')
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="divide-y rounded-lg border bg-card">
      {items.slice(0, limit ?? items.length).map((it, i) => (
        <div key={it.q}>
          <button
            type="button"
            className="flex w-full items-center justify-between gap-4 p-4 text-start font-medium"
            aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)}
          >
            {it.q}
            <ChevronDown className={cn('size-4 shrink-0 transition-transform', open === i && 'rotate-180')} />
          </button>
          {open === i && <p className="px-4 pb-4 text-sm text-muted-foreground">{it.a}</p>}
        </div>
      ))}
    </div>
  )
}

export function FaqPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHero title={t('marketing:faq.title')} />
      <Section><div className="mx-auto max-w-3xl"><FaqList /></div></Section>
    </>
  )
}

export function HelpPage() {
  const { t } = useTranslation()
  const topics = useTList<{ title: string; steps: string[] }>('marketing:help.topics')
  const status = useTList<{ module: string; status: 'available' | 'planned'; phase: string }>('marketing:help.status')
  return (
    <>
      <PageHero title={t('marketing:help.title')} subtitle={t('marketing:help.subtitle')} />
      <Section>
        <div className="grid gap-4 md:grid-cols-2">
          {topics.map((topic) => (
            <div key={topic.title} className="rounded-lg border bg-card p-5">
              <h2 className="font-semibold">{topic.title}</h2>
              <ol className="mt-3 list-decimal space-y-1.5 ps-5 text-sm text-muted-foreground">
                {topic.steps.map((s) => <li key={s}>{s}</li>)}
              </ol>
            </div>
          ))}
        </div>
      </Section>
      <Section className="bg-card">
        <SectionHeading title={t('marketing:help.status_title')} subtitle={t('marketing:help.status_subtitle')} />
        <div className="mx-auto max-w-3xl divide-y rounded-lg border bg-background">
          {status.map((s) => (
            <div key={s.module} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>{s.module}</span>
              <Badge variant={s.status === 'available' ? 'success' : 'muted'}>{s.phase}</Badge>
            </div>
          ))}
        </div>
      </Section>
    </>
  )
}

function LegalPage({ ns }: { ns: 'privacy' | 'terms' }) {
  const { t } = useTranslation()
  const sections = useTList<{ title: string; text: string }>(`marketing:${ns}.sections`)
  return (
    <>
      <PageHero title={t(`marketing:${ns}.title`)} />
      <Section>
        <div className="mx-auto max-w-3xl space-y-6">
          <Alert variant="warning" title={t('marketing:legal.draft_title')}>{t('marketing:legal.draft_text')}</Alert>
          {sections.map((s) => (
            <div key={s.title}>
              <h2 className="text-lg font-semibold">{s.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
            </div>
          ))}
        </div>
      </Section>
    </>
  )
}

export const PrivacyPage = () => <LegalPage ns="privacy" />
export const TermsPage = () => <LegalPage ns="terms" />
