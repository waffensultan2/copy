"use client"

import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import {
  Search,
  CalendarDays,
  Calendar,
  MapPin,
  ArrowRight,
  Loader2,
  Users,
} from "lucide-react"

import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

const API_URL = "http://127.0.0.1:8787"

type Event = {
  id: string
  name: string
  venue: string
  startDate: string
  endDate: string
  maxCapacity: number
  status: string
  attendeeCount: number
  booth: {
    id: string
    name: string
  }
}

type CompanyResponse = {
  company: string
  events: Event[]
}

type SortKey = "date" | "attendees"

const STATUS_GROUPS = [
  { key: "active", label: "Active" },
  { key: "planning", label: "Planning" },
  { key: "completed", label: "Completed" },
]

const SORT_OPTIONS: {
  value: SortKey
  label: string
  icon: typeof Calendar
}[] = [
  { value: "date", label: "Date", icon: Calendar },
  { value: "attendees", label: "Attendees", icon: Users },
]

export default function CompanyPage() {
  const params = useParams()
  const router = useRouter()

  const company = decodeURIComponent(params.company as string)

  const [events, setEvents] = useState<Event[]>([])
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [sortBy, setSortBy] = useState<Record<string, SortKey>>({
    active: "date",
    planning: "date",
    completed: "date",
  })

  async function fetchEvents(searchTerm = "") {
    try {
      setLoading(true)
      setError("")

      const query = searchTerm.trim()
        ? `?search=${encodeURIComponent(searchTerm)}`
        : ""

      const response = await fetch(
        `${API_URL}/api/${encodeURIComponent(company)}${query}`
      )

      if (!response.ok) {
        throw new Error("Failed to fetch events")
      }

      const data: CompanyResponse = await response.json()

      setEvents(data.events)
    } catch (error) {
      console.error(error)
      setError("Unable to load your events.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (company) {
      fetchEvents()
    }
  }, [company])

  function handleSearch(event: React.FormEvent) {
    event.preventDefault()
    fetchEvents(search)
  }

  function formatDate(date: string) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(date))
  }

  function handleEventClick(eventId: string) {
    router.push(`/company/${encodeURIComponent(company)}/event/${eventId}`)
  }

  function sortEvents(list: Event[], sortKey: SortKey) {
    const sorted = [...list]

    if (sortKey === "date") {
      sorted.sort(
        (a, b) =>
          new Date(a.startDate).getTime() - new Date(b.startDate).getTime()
      )
    } else {
      sorted.sort((a, b) => b.attendeeCount - a.attendeeCount)
    }

    return sorted
  }

  function getStatusBadgeClass(status: string) {
    switch (status.toLowerCase()) {
      case "active":
        return "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50"

      case "planning":
        return "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-50"

      case "completed":
        return "border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-100"

      default:
        return "border-[#B9DDF8] bg-[#EAF5FF] text-[#0065B3] hover:bg-[#EAF5FF]"
    }
  }

  function SortToggle({ groupKey }: { groupKey: string }) {
    return (
      <div className="inline-flex rounded-md border border-[#D5E8F7] bg-[#F5FAFF] p-0.5">
        {SORT_OPTIONS.map((opt) => {
          const Icon = opt.icon
          const isActive = sortBy[groupKey] === opt.value

          return (
            <button
              key={opt.value}
              type="button"
              onClick={() =>
                setSortBy((prev) => ({
                  ...prev,
                  [groupKey]: opt.value,
                }))
              }
              className={cn(
                "flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors",
                isActive
                  ? "bg-[#0070C9] text-white shadow-sm"
                  : "text-muted-foreground hover:bg-[#EAF5FF] hover:text-[#0070C9]"
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {opt.label}
            </button>
          )
        })}
      </div>
    )
  }

  function EventCard({ event }: { event: Event }) {
    return (
      <Card className="group border-[#DCECF8] bg-white transition-all hover:border-[#9CCFF0] hover:shadow-md">
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="text-xl text-[#12344D]">
                {event.name}
              </CardTitle>

              <Badge
                className={cn(
                  "mt-3 capitalize",
                  getStatusBadgeClass(event.status)
                )}
              >
                {event.status}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <div className="space-y-3 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 shrink-0 text-[#0070C9]" />
              <span>
                {formatDate(event.startDate)} – {formatDate(event.endDate)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 shrink-0 text-[#0070C9]" />
              <span>{event.venue}</span>
            </div>

            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 shrink-0 text-[#0070C9]" />
              <span>{event.attendeeCount.toLocaleString()} attendees</span>
            </div>
          </div>

          <div className="mt-6 border-t border-[#E5F0F8] pt-5">
            <p className="mb-1 text-xs font-semibold tracking-wide text-[#0070C9] uppercase">
              Your booth
            </p>

            <p className="text-sm font-medium text-[#12344D]">
              {event.booth.name}
            </p>
          </div>

          <Button
            className="mt-6 w-full bg-[#0070C9] hover:bg-[#0056A6]"
            onClick={() => handleEventClick(event.id)}
          >
            View event analytics
            <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <main className="min-h-screen bg-[#F5FAFF]">
      <div className="mx-auto max-w-6xl px-6 py-12">
        {/* Header */}
        <div className="mb-10">
          <p className="mb-2 text-sm font-semibold tracking-wide text-[#0070C9] uppercase">
            Sponsor Portal
          </p>

          <h1 className="text-3xl font-semibold tracking-tight text-[#12344D]">
            {company}
          </h1>

          <p className="mt-2 text-muted-foreground">
            View the performance of your booths across your events.
          </p>
        </div>

        {/* Search */}
        <form onSubmit={handleSearch} className="mb-8 flex max-w-xl gap-3">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#0070C9]" />

            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search events..."
              className="border-[#D5E8F7] bg-white pl-9 focus-visible:border-[#0070C9] focus-visible:ring-[#0070C9]/20"
            />
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="bg-[#0070C9] hover:bg-[#0056A6]"
          >
            Search
          </Button>
        </form>

        {/* Result count */}
        {!loading && !error && (
          <p className="mb-5 text-sm text-muted-foreground">
            {events.length} {events.length === 1 ? "event" : "events"}
          </p>
        )}

        {/* Loading */}
        {loading && (
          <div className="flex min-h-64 items-center justify-center">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-[#0070C9]" />
              Loading events...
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

        {/* No events */}
        {!loading && !error && events.length === 0 && (
          <Card className="border-[#DCECF8] bg-white">
            <CardContent className="flex min-h-40 flex-col items-center justify-center text-center">
              <p className="font-medium text-[#12344D]">No events found</p>

              <p className="mt-1 text-sm text-muted-foreground">
                Try searching for a different event.
              </p>
            </CardContent>
          </Card>
        )}

        {/* Grouped events */}
        {!loading && !error && events.length > 0 && (
          <div className="space-y-12">
            {STATUS_GROUPS.map((group) => {
              const groupEvents = events.filter(
                (event) => event.status?.toLowerCase() === group.key
              )

              if (groupEvents.length === 0) return null

              const sortedEvents = sortEvents(groupEvents, sortBy[group.key])

              return (
                <div key={group.key}>
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-lg font-semibold tracking-tight text-[#12344D]">
                      {group.label}

                      <span className="ml-2 text-sm font-normal text-[#0070C9]">
                        ({groupEvents.length})
                      </span>
                    </h2>

                    <SortToggle groupKey={group.key} />
                  </div>

                  <div className="grid gap-5 md:grid-cols-2">
                    {sortedEvents.map((event) => (
                      <EventCard key={event.id} event={event} />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </main>
  )
}
