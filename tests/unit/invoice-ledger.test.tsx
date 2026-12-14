import { act } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import i18n from '@/i18n'
import { WorkspaceContext } from '@/features/organizations/workspace-context'
import { InvoicesPage } from '@/features/commerce/invoices-page'
import { getInvoice, listInvoices, payInvoice, returnSale, type Invoice } from '@/services/commerce'
import { invoiceReceipt } from '@/features/commerce/invoice-print'
import type { Organization } from '@/types/domain'
const { print } = vi.hoisted(() => ({print:vi.fn().mockResolvedValue(true)}))
vi.mock('@/features/printing/use-print',()=>({usePrint:()=>({print,printing:false})}))
vi.mock('@/services/commerce',()=>({getInvoice:vi.fn(),listInvoices:vi.fn(),payInvoice:vi.fn(),returnSale:vi.fn()}))
const invoice: Invoice = {document:{id:'invoice',kind:'sale',number:'SALE-42',customer_name:'Customer',currency:'MRU',total:'150',cost:'100',created_at:'2026-12-14T12:00:00Z',journal_entry_id:'journal',outstanding:'100',paid_amount:'50',net_total:'150',returned_total:'0',payment_status:'partial'},issuer:{name:'Original shop'},party:{name:'Customer'},branch:'Main',original_number:null,lines:[{item_id:'item',item_name:'Tea',sku:'TEA',quantity:'1',unit_price:'150',total:'150',returned_quantity:'0'}],payments:[],returns:[]}
beforeEach(async()=>{
 await act(()=>i18n.changeLanguage('en'))
 vi.clearAllMocks();vi.mocked(listInvoices).mockResolvedValue({total:1,rows:[invoice.document]});vi.mocked(getInvoice).mockResolvedValue(invoice)
})
function setup(){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});return render(<QueryClientProvider client={client}><WorkspaceContext.Provider value={{organization:{id:'org',name:'Current shop',base_currency:'MRU'} as Organization,branchId:null,can:()=>true,isModuleEnabled:()=>true}}><MemoryRouter initialEntries={['/app/m/invoices?invoice=invoice']}><InvoicesPage /></MemoryRouter></WorkspaceContext.Provider></QueryClientProvider>)}
it('prints the stored issuer and server settlement totals without posting a sale',async()=>{
 setup();await screen.findByText('Original shop — Main — Customer')
 fireEvent.click(screen.getByRole('button',{name:'Print / reprint receipt'}))
 await waitFor(()=>expect(print).toHaveBeenCalledTimes(1))
 const printed=print.mock.calls[0]!
 expect(printed[0]).toBe('invoice');expect(printed[1]).toBe('invoice');expect(printed[2].business.name).toBe('Original shop')
 expect(printed[2].totals.at(-1).value).toContain('100')
 expect(payInvoice).not.toHaveBeenCalled();expect(returnSale).not.toHaveBeenCalled()
})
it('collection retries use one operation key and preserve the entered amount',async()=>{
 vi.mocked(payInvoice).mockRejectedValueOnce(new Error('network_error')).mockResolvedValue({id:'payment',number:'PAY-1',outstanding:'75'})
 setup();const amount=await screen.findByLabelText('Amount');fireEvent.change(amount,{target:{value:'25'}})
 fireEvent.change(screen.getByLabelText('Payment reference'),{target:{value:'Actual cash'}})
 const submit=screen.getByRole('button',{name:'Confirm and post payment'});fireEvent.click(submit)
 await waitFor(()=>expect(payInvoice).toHaveBeenCalledTimes(1));await waitFor(()=>expect(submit).not.toBeDisabled());fireEvent.click(submit)
 await waitFor(()=>expect(payInvoice).toHaveBeenCalledTimes(2))
 const calls=vi.mocked(payInvoice).mock.calls;expect(calls[1]).toEqual(calls[0]);expect(calls[0]!.slice(0,4)).toEqual(['org','invoice','25','Actual cash'])
})
it('partial return sends only selected quantities and the reason',async()=>{
 vi.mocked(returnSale).mockResolvedValue({...invoice.document,id:'return',kind:'sale_return'})
 setup();const quantity=await screen.findByLabelText(/Tea \(Returnable/);fireEvent.change(quantity,{target:{value:'0.5'}})
 fireEvent.change(screen.getByLabelText('Return reason'),{target:{value:'Damaged item'}})
 fireEvent.click(screen.getByRole('button',{name:'Confirm returned goods and refund'}))
 await waitFor(()=>expect(returnSale).toHaveBeenCalledTimes(1))
 expect(vi.mocked(returnSale).mock.calls[0]!.slice(0,4)).toEqual(['org','invoice',[{item_id:'item',quantity:'0.5'}],'Damaged item'])
})
it('credit note shows original invoice and server refund rather than a cash-sale label',()=>{
 const receipt=invoiceReceipt({...invoice,original_number:'SALE-42',document:{...invoice.document,kind:'sale_return',number:'CRN-1',paid_at_post:'20',reason:'Returned'}} ,'en',i18n.t.bind(i18n))
 expect(receipt.title).toBe('Credit note');expect(receipt.footer).toContain('SALE-42');expect(receipt.totals.at(-1)?.value).toContain('20');expect(receipt.payment).toBeUndefined()
})

it('keeps printing available but hides money operations on an expired invoice',async()=>{
 vi.mocked(getInvoice).mockResolvedValue({...invoice,can_write:false})
 setup();await screen.findByText('Original shop — Main — Customer')
 expect(screen.queryByRole('button',{name:'Confirm and post payment'})).not.toBeInTheDocument()
 expect(screen.queryByRole('button',{name:'Confirm returned goods and refund'})).not.toBeInTheDocument()
 expect(screen.getByRole('button',{name:'Print / reprint receipt'})).toBeEnabled()
})
