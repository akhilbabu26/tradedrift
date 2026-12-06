import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Users,
  ShieldCheck,
  Ban,
  Wallet,
  UserPlus,
  Search,
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Check,
} from 'lucide-react'
import { adminApi, type AdminUserSummary } from '../../api/admin'
import UserDetailsPanel, { getUserStatusBadge } from '../../components/admin/UserDetailsPanel'

const PAGE_SIZE = 10

type JoinedFilter = '' | '24h' | '7d' | '30d'

function formatShortDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  })
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserSummary[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)

  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [joinedFilter, setJoinedFilter] = useState<JoinedFilter>('')

  const [kpiTotals, setKpiTotals] = useState<{
    total: number | null
    active: number | null
    suspended: number | null
  }>({ total: null, active: null, suspended: null })

  const [loadingList, setLoadingList] = useState(true)
  const [loadingStats, setLoadingStats] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
      setPage(0)
    }, 250)
    return () => window.clearTimeout(t)
  }, [searchInput])

  const loadKpiStats = useCallback(async () => {
    setLoadingStats(true)
    const [allRes, activeRes, suspRes] = await Promise.allSettled([
      adminApi.getUsers({ limit: 1, offset: 0 }),
      adminApi.getUsers({ status: 'VERIFIED', limit: 1, offset: 0 }),
      adminApi.getUsers({ status: 'SUSPENDED', limit: 1, offset: 0 }),
    ])

    const isUnauth = (err: unknown) => {
      const s = (err as { response?: { status?: number } })?.response?.status
      return s === 401 || s === 403
    }
    if (
      (allRes.status === 'rejected' && isUnauth(allRes.reason)) ||
      (activeRes.status === 'rejected' && isUnauth(activeRes.reason))
    ) {
      setAuthError('Admin authorization required. Your session lacks admin privileges or has expired.')
      setLoadingStats(false)
      return
    }

    setKpiTotals({
      total: allRes.status === 'fulfilled' ? allRes.value.data.total : null,
      active: activeRes.status === 'fulfilled' ? activeRes.value.data.total : null,
      suspended: suspRes.status === 'fulfilled' ? suspRes.value.data.total : null,
    })
    setLoadingStats(false)
  }, [])

  const loadUsers = useCallback(async () => {
    setLoadingList(true)
    setListError(null)
    try {
      const res = await adminApi.getUsers({
        search: debouncedSearch || undefined,
        status: statusFilter || undefined,
        role: roleFilter || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })
      const rows = res.data.users ?? []
      setUsers(rows)
      setTotal(res.data.total ?? rows.length)
      setAuthError(null)
      setSelectedUserId((prev) => {
        if (prev && rows.some((u) => u.user_id === prev)) return prev
        return rows[0]?.user_id ?? null
      })
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 401 || status === 403) {
        setAuthError('Admin authorization required. Your session lacks admin privileges or has expired.')
      } else {
        setListError('Failed to fetch users from /api/v1/admin/users')
      }
    } finally {
      setLoadingList(false)
    }
  }, [debouncedSearch, statusFilter, roleFilter, page])

  useEffect(() => {
    void loadKpiStats()
  }, [loadKpiStats])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  useEffect(() => {
    if (!openMenuId) return
    const close = () => setOpenMenuId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [openMenuId])

  const visibleUsers = useMemo(() => {
    if (!joinedFilter) return users
    const hours = joinedFilter === '24h' ? 24 : joinedFilter === '7d' ? 168 : 720
    const cutoff = Date.now() - hours * 3600_000
    return users.filter((u) => {
      const ts = new Date(u.created_at).getTime()
      return !Number.isNaN(ts) && ts >= cutoff
    })
  }, [users, joinedFilter])

  const selectedUser = useMemo(
    () => users.find((u) => u.user_id === selectedUserId) ?? null,
    [users, selectedUserId]
  )

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const handleMutationSuccess = () => {
    void loadKpiStats()
    void loadUsers()
  }

  if (authError) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-red-300">
        <h2 className="text-base font-semibold text-white">Authorization Error</h2>
        <p className="text-sm mt-1">{authError}</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Users &amp; Wallets</h1>
          <p className="text-sm text-slate-400 mt-1">
            Manage user accounts, access, and asset wallets
          </p>
        </div>

        <button
          type="button"
          disabled
          title="POST /api/v1/admin/users is not exposed by backend; user registration is handled via /auth/register."
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#161B22] border border-white/[0.08] text-xs font-medium text-slate-400 cursor-not-allowed self-start sm:self-auto"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>Create User</span>
        </button>
      </div>

      {/* Four KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Total Users</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loadingStats && kpiTotals.total === null
                  ? '—'
                  : (kpiTotals.total ?? '—').toLocaleString()}
              </p>
              <p className="text-xs text-[#00C995] mt-1">Registered accounts</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Active Users</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loadingStats && kpiTotals.active === null
                  ? '—'
                  : (kpiTotals.active ?? '—').toLocaleString()}
              </p>
              <p className="text-xs text-[#00C995] mt-1">Verified status</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-red-500/15 text-red-400 flex items-center justify-center shrink-0">
              <Ban className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Suspended Users</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loadingStats && kpiTotals.suspended === null
                  ? '—'
                  : (kpiTotals.suspended ?? '—').toLocaleString()}
              </p>
              <p className="text-xs text-red-400 mt-1">Access revoked</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Frozen Wallets</p>
              <p className="text-2xl font-bold text-white mt-1">—</p>
              <p className="text-xs text-slate-400 mt-1">Wallet stats not exposed</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Users Table (Left) + User Details Panel (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 rounded-xl border border-white/[0.08] bg-[#11161D] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">Users</h2>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-xs font-medium text-slate-300">
                  {total.toLocaleString()} users
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Search, filter, and manage user accounts
              </p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by ID, email, or username..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0F14] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00C995]/50"
              />
            </div>
          </div>

          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(0)
              }}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="">Status: All</option>
              <option value="VERIFIED">Status: Active (Verified)</option>
              <option value="SUSPENDED">Status: Suspended</option>
              <option value="PENDING_VERIFICATION">Status: Pending</option>
              <option value="BANNED">Status: Banned</option>
            </select>

            <select
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value)
                setPage(0)
              }}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="">Role: All</option>
              <option value="user">Role: User</option>
              <option value="admin">Role: Admin</option>
            </select>

            <select
              aria-label="Filter by joined date"
              value={joinedFilter}
              onChange={(e) => setJoinedFilter(e.target.value as JoinedFilter)}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="">Joined: All time</option>
              <option value="24h">Joined: Last 24h</option>
              <option value="7d">Joined: Last 7 days</option>
              <option value="30d">Joined: Last 30 days</option>
            </select>
          </div>

          {/* Table */}
          {loadingList ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading users...</div>
          ) : listError ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300 flex items-center justify-between">
              <span>{listError}</span>
              <button
                type="button"
                onClick={() => void loadUsers()}
                className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 font-medium"
              >
                Retry
              </button>
            </div>
          ) : visibleUsers.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No users match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-2 w-7">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="py-2.5 px-2">User ID</th>
                    <th className="py-2.5 px-2">Username</th>
                    <th className="py-2.5 px-2">Email</th>
                    <th className="py-2.5 px-2">Role</th>
                    <th className="py-2.5 px-2">Status</th>
                    <th className="py-2.5 px-2">Created At</th>
                    <th className="py-2.5 pl-2 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {visibleUsers.map((u) => {
                    const isSelected = u.user_id === selectedUserId
                    const badge = getUserStatusBadge(u.status)
                    return (
                      <tr
                        key={u.user_id}
                        onClick={() => setSelectedUserId(u.user_id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#00C995]/[0.07] outline outline-1 outline-[#00C995]/40'
                            : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className="py-3 pr-2">
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border ${
                              isSelected
                                ? 'bg-[#00C995] border-[#00C995] text-[#071014]'
                                : 'border-white/[0.2] bg-transparent'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                        </td>
                        <td className="py-3 px-2 font-mono text-slate-300 whitespace-nowrap">
                          {u.user_id.slice(0, 8)}
                        </td>
                        <td className="py-3 px-2 font-medium text-white whitespace-nowrap">
                          {u.username}
                        </td>
                        <td className="py-3 px-2 text-slate-300 max-w-[160px] truncate">
                          {u.email}
                        </td>
                        <td className="py-3 px-2">
                          <span className="inline-flex px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.08] text-[11px] text-slate-300 capitalize">
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badge.cls}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3 px-2 text-slate-400 whitespace-nowrap">
                          {formatShortDate(u.created_at)}
                        </td>
                        <td className="py-3 pl-2 text-right relative">
                          <button
                            type="button"
                            aria-label={`Actions for ${u.username}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              setOpenMenuId((prev) => (prev === u.user_id ? null : u.user_id))
                            }}
                            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.06]"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {openMenuId === u.user_id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-10 z-20 w-40 rounded-lg bg-[#161B22] border border-white/[0.1] shadow-xl py-1 text-left"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedUserId(u.user_id)
                                  setOpenMenuId(null)
                                }}
                                className="w-full px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06] text-left"
                              >
                                Inspect User &amp; Wallets
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Server-Side Pagination */}
          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              Showing {total === 0 ? 0 : page * PAGE_SIZE + 1}–
              {Math.min((page + 1) * PAGE_SIZE, total)} of {total.toLocaleString()} users
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page === 0 || loadingList}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                aria-label="Previous page"
                className="p-1.5 rounded-md bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2.5 py-1 rounded-md bg-[#00C995] text-[#071014] font-semibold">
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= totalPages || loadingList}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
                className="p-1.5 rounded-md bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: User Details & Wallets Panel */}
        <div className="xl:col-span-5">
          <UserDetailsPanel
            user={selectedUser}
            onClose={() => setSelectedUserId(null)}
            onMutationSuccess={handleMutationSuccess}
          />
        </div>
      </div>
    </div>
  )
}
