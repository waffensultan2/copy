"use client"

import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import {
  ArrowLeft,
  Loader2,
  Users,
  Trophy,
  TrendingUp,
  LayoutGrid,
  UserSquare2,
  Target,
  Building2,
  Briefcase,
  CheckCircle2,
  XCircle,
  Percent,
  Info,
} from "lucide-react"
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table"
import { cn } from "@/lib/utils"

const API_URL = "http://127.0.0.1:8787"

type EventOverview = {
  event: {
    id: string
    name: string
    venue: string
    startDate: string
    endDate: string
    status: string
  }
  booth: {
    id: string
    name: string
  }
  visitCount: number
  peerRanking: {
    rank: number
    totalBooths: number
  }
  trafficOverTime: {
    label: string
    count: number
  }[]
}

type BreakdownEntry = {
  label: string
  count: number
}

type VisitorProfile = {
  totalVisitors: number
  companyBreakdown: BreakdownEntry[]
  jobTitleBreakdown: BreakdownEntry[]
}

type Lead = {
  company: string
  jobTitle: string
  intentBucket: string
  visitedBooth: boolean
}

type Leads = {
  totalLeads: number
  intentBreakdown: BreakdownEntry[]
  boothVisitOverlapPct: number
  leadList: Lead[]
}

type EventResponse = {
  overview: EventOverview
  visitor_profile: VisitorProfile
  leads: Leads
}

type TabKey = "overview" | "visitor-profile" | "leads"

const TABS: {
  key: TabKey
  label: string
  icon: typeof LayoutGrid
  enabled: boolean
}[] = [
  { key: "overview", label: "Overview", icon: LayoutGrid, enabled: true },
  {
    key: "visitor-profile",
    label: "Visitor Profile",
    icon: UserSquare2,
    enabled: true,
  },
  { key: "leads", label: "Leads", icon: Target, enabled: true },
]

export default function EventPage() {
  const params = useParams()
  const router = useRouter()

  const company = decodeURIComponent(params.company as string)
  const eventId = params.event as string

  const [activeTab, setActiveTab] = useState<TabKey>("overview")
  const [data, setData] = useState<EventResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    async function fetchEvent() {
      try {
        setLoading(true)
        setError("")

        const response = await fetch(
          `${API_URL}/api/${encodeURIComponent(company)}/event/${eventId}`
        )

        if (!response.ok) {
          throw new Error("Failed to fetch event")
        }

        const json: EventResponse = await response.json()
        setData(json)
      } catch (err) {
        console.error(err)
        setError("Unable to load this event.")
      } finally {
        setLoading(false)
      }
    }

    if (company && eventId) {
      fetchEvent()
    }
  }, [company, eventId])

  function formatDate(date: string) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(date))
  }

  function handleBack() {
    router.push(`/company/${encodeURIComponent(company)}`)
  }

  function BreakdownList({
    entries,
    total,
  }: {
    entries: BreakdownEntry[]
    total: number
  }) {
    if (entries.length === 0 || total === 0) {
      return (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No data yet.
        </p>
      )
    }

    return (
      <div className="space-y-4">
        {entries.map((entry) => {
          const pct = total > 0 ? Math.round((entry.count / total) * 100) : 0

          return (
            <div key={entry.label}>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="font-medium">{entry.label}</span>
                <span className="text-muted-foreground">
                  {entry.count} · {pct}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#EAF5FF]">
                <div
                  className="h-full rounded-full bg-[#0070C9]"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  const overview = data?.overview
  const visitorProfile = data?.visitor_profile
  const leads = data?.leads

  return (
    <main className="min-h-screen bg-[#F5FAFF] pb-24">
      <div className="mx-auto max-w-6xl px-6 py-12">
        {/* Header */}
        <div className="mb-10">
          <Button
            variant="ghost"
            size="sm"
            className="mb-4 -ml-2 text-[#0070C9] hover:bg-[#EAF5FF] hover:text-[#0056A6]"
            onClick={handleBack}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to events
          </Button>

          {overview && (
            <>
              <div className="flex items-center gap-3">
                <h1 className="text-3xl font-semibold tracking-tight text-[#12344D]">
                  {overview.event.name}
                </h1>
                <Badge
                  className={cn(
                    "border-[#B9DDF8] bg-[#EAF5FF] text-[#0065B3] capitalize hover:bg-[#EAF5FF]"
                  )}
                >
                  {overview.event.status}
                </Badge>
              </div>

              <p className="mt-2 text-muted-foreground">
                {overview.event.venue} · {formatDate(overview.event.startDate)}{" "}
                – {formatDate(overview.event.endDate)}
              </p>

              <p className="mt-1 text-sm text-muted-foreground">
                Booth:{" "}
                <span className="font-medium text-[#12344D]">
                  {overview.booth.name}
                </span>
              </p>
            </>
          )}
        </div>

        {/* Loading */}
        {loading && (
          <div className="flex min-h-64 items-center justify-center">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-[#0070C9]" />
              Loading event...
            </div>
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <Card className="border-[#DCECF8] bg-white">
            <CardContent className="flex min-h-40 items-center justify-center">
              <p className="text-sm text-destructive">{error}</p>
            </CardContent>
          </Card>
        )}

        {/* Overview tab content */}
        {!loading && !error && overview && activeTab === "overview" && (
          <div className="space-y-6">
            <div className="grid gap-5 md:grid-cols-2">
              <Card className="border-[#DCECF8] bg-white">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                    <Users className="h-4 w-4 text-[#0070C9]" />
                    Booth visits
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-4xl font-semibold tracking-tight text-[#12344D]">
                    {overview.visitCount.toLocaleString()}
                  </p>
                </CardContent>
              </Card>

              <Card className="border-[#DCECF8] bg-white">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                    <Trophy className="h-4 w-4 text-[#0070C9]" />
                    Peer ranking
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-4xl font-semibold tracking-tight text-[#12344D]">
                    #{overview.peerRanking.rank}
                    <span className="ml-2 text-lg font-normal text-muted-foreground">
                      of {overview.peerRanking.totalBooths} booths
                    </span>
                  </p>
                </CardContent>
              </Card>
            </div>

            <Card className="border-[#DCECF8] bg-white">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                  <TrendingUp className="h-4 w-4 text-[#0070C9]" />
                  Traffic over time
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={overview.trafficOverTime}>
                      <defs>
                        <linearGradient
                          id="trafficFill"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor="#0070C9"
                            stopOpacity={0.25}
                          />
                          <stop
                            offset="100%"
                            stopColor="#0070C9"
                            stopOpacity={0}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#DCECF8"
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 12 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 12 }}
                        tickLine={false}
                        axisLine={false}
                        width={32}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 8,
                          fontSize: 12,
                          border: "1px solid #D5E8F7",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="count"
                        stroke="#0070C9"
                        strokeWidth={2}
                        fill="url(#trafficFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Visitor Profile tab content */}
        {!loading &&
          !error &&
          visitorProfile &&
          activeTab === "visitor-profile" && (
            <div className="space-y-6">
              <Card className="border-[#DCECF8] bg-white">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                    <Users className="h-4 w-4 text-[#0070C9]" />
                    Unique visitors
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-4xl font-semibold tracking-tight text-[#12344D]">
                    {visitorProfile.totalVisitors.toLocaleString()}
                  </p>
                </CardContent>
              </Card>

              <div className="grid gap-5 md:grid-cols-2">
                <Card className="border-[#DCECF8] bg-white">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                      <Building2 className="h-4 w-4 text-[#0070C9]" />
                      By company
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <BreakdownList
                      entries={visitorProfile.companyBreakdown}
                      total={visitorProfile.totalVisitors}
                    />
                  </CardContent>
                </Card>

                <Card className="border-[#DCECF8] bg-white">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                      <Briefcase className="h-4 w-4 text-[#0070C9]" />
                      By job title
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <BreakdownList
                      entries={visitorProfile.jobTitleBreakdown}
                      total={visitorProfile.totalVisitors}
                    />
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

        {/* Leads tab content */}
        {!loading && !error && leads && activeTab === "leads" && (
          <div className="space-y-6">
            <div className="flex items-start gap-2.5 rounded-lg border border-[#D5E8F7] bg-[#EAF5FF] px-4 py-3 text-sm text-[#36566D]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0070C9]" />
              <p>
                A lead is anyone who filled out the event survey and picked{" "}
                <span className="font-medium text-[#12344D]">{company}</span> as
                the partner they want to connect with. Intent comes from their
                cloud-deployment timeline answer, and "visited booth" checks
                whether they also scanned in at your booth.
              </p>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <Card className="border-[#DCECF8] bg-white">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                    <Target className="h-4 w-4 text-[#0070C9]" />
                    Total leads
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-4xl font-semibold tracking-tight text-[#12344D]">
                    {leads.totalLeads.toLocaleString()}
                  </p>
                </CardContent>
              </Card>

              <Card className="border-[#DCECF8] bg-white">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base font-medium text-muted-foreground">
                    <Percent className="h-4 w-4 text-[#0070C9]" />
                    Booth visit overlap
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-4xl font-semibold tracking-tight text-[#12344D]">
                    {leads.boothVisitOverlapPct}%
                    <span className="ml-2 text-lg font-normal text-muted-foreground">
                      of leads visited the booth
                    </span>
                  </p>
                </CardContent>
              </Card>
            </div>

            <Card className="border-[#DCECF8] bg-white">
              <CardHeader>
                <CardTitle className="text-base font-medium text-muted-foreground">
                  Intent breakdown
                </CardTitle>
              </CardHeader>
              <CardContent>
                <BreakdownList
                  entries={leads.intentBreakdown}
                  total={leads.totalLeads}
                />
              </CardContent>
            </Card>

            <Card className="border-[#DCECF8] bg-white">
              <CardHeader>
                <CardTitle className="text-base font-medium text-muted-foreground">
                  Lead list
                </CardTitle>
              </CardHeader>
              <CardContent>
                {leads.leadList.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No leads yet.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="border-[#DCECF8] hover:bg-transparent">
                        <TableHead>Company</TableHead>
                        <TableHead>Job title</TableHead>
                        <TableHead>Intent</TableHead>
                        <TableHead className="text-right">
                          Visited booth
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {leads.leadList.map((lead, i) => (
                        <TableRow
                          key={`${lead.company}-${lead.jobTitle}-${i}`}
                          className="border-[#E5F0F8]"
                        >
                          <TableCell className="font-medium">
                            {lead.company}
                          </TableCell>
                          <TableCell>{lead.jobTitle}</TableCell>
                          <TableCell>
                            <Badge className="border-[#B9DDF8] bg-[#EAF5FF] text-[#0065B3] hover:bg-[#EAF5FF]">
                              {lead.intentBucket}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 text-sm",
                                lead.visitedBooth
                                  ? "text-emerald-600"
                                  : "text-slate-400"
                              )}
                            >
                              {lead.visitedBooth ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Yes
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-3.5 w-3.5" />
                                  No
                                </>
                              )}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Fixed bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 border-t border-[#DCECF8] bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/80">
        <div className="mx-auto flex max-w-6xl">
          {TABS.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.key

            return (
              <button
                key={tab.key}
                type="button"
                disabled={!tab.enabled}
                onClick={() => tab.enabled && setActiveTab(tab.key)}
                className={cn(
                  "flex flex-1 flex-col items-center gap-1 py-3 text-xs font-medium transition-colors",
                  isActive
                    ? "text-[#0070C9]"
                    : tab.enabled
                      ? "text-muted-foreground hover:text-[#0070C9]"
                      : "cursor-not-allowed text-muted-foreground/40"
                )}
              >
                <Icon className="h-5 w-5" />
                {tab.label}
              </button>
            )
          })}
        </div>
      </nav>
    </main>
  )
}
