import { useParams } from 'react-router'
import { CommercePage } from './commerce-page'
import { PlannedModulePage } from '@/features/common/planned-module-page'
export function ModulePage() { const { module } = useParams(); return ['sales','inventory','warehouses','pos'].includes(module ?? '') ? <CommercePage /> : <PlannedModulePage /> }
