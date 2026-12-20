import '@/app/platform.css'
import { openCompanies } from '@/components/platform/page'
export default async function Page({ params }: { params: Promise<{ path: string[] }> }) {
  return openCompanies((await params).path)
}
