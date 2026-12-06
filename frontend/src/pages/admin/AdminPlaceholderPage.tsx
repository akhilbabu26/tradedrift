import { Link } from 'react-router-dom'
import { ArrowLeft, Wrench } from 'lucide-react'

interface AdminPlaceholderPageProps {
  title: string
  description: string
}

export default function AdminPlaceholderPage({ title, description }: AdminPlaceholderPageProps) {
  return (
    <div className="max-w-3xl mx-auto py-12">
      <div className="rounded-2xl bg-[#0e1215] border border-[#252d32] p-8 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#00C995]/10 border border-[#00C995]/30 text-[#00C995] flex items-center justify-center mx-auto mb-4">
          <Wrench size={22} />
        </div>
        <h1 className="text-xl font-bold text-white">{title}</h1>
        <p className="text-sm text-[#94A3B8] mt-2">{description}</p>
        <Link
          to="/admin"
          className="inline-flex items-center gap-2 mt-6 px-4 py-2 rounded-xl bg-[#14181d] border border-[#252d32] text-xs font-semibold text-white hover:border-[#00C995]/50 transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Back to Command Center</span>
        </Link>
      </div>
    </div>
  )
}
