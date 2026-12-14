import { useParams } from 'react-router'
import { InvoicesPage } from './invoices-page'
import { PartiesPage } from './parties-page'
import { CommercePage } from './commerce-page'
import { PlannedModulePage } from '@/features/common/planned-module-page'
export function ModulePage() { const { module } = useParams(); return module === 'invoices' ? <InvoicesPage /> : ['customers','suppliers'].includes(module ?? '') ? <PartiesPage /> : ['sales','inventory','warehouses','pos','purchases'].includes(module ?? '') ? <CommercePage /> : <PlannedModulePage /> }
