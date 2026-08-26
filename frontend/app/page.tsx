"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Button } from "@/components/ui/button"

const API_URL = "http://127.0.0.1:8787"

export default function Home() {
  const router = useRouter()

  const [companies, setCompanies] = useState<string[]>([])
  const [company, setCompany] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    async function fetchCompanies() {
      try {
        const response = await fetch(`${API_URL}/api/companies`)

        if (!response.ok) {
          throw new Error("Failed to fetch companies")
        }

        const data = await response.json()

        setCompanies(data.companies)
      } catch (error) {
        console.error(error)
        setError("Unable to load companies.")
      } finally {
        setLoading(false)
      }
    }

    fetchCompanies()
  }, [])

  function handleContinue() {
    if (!company) return

    router.push(`/company/${encodeURIComponent(company)}`)
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F5FAFF] px-6">
      {/* Decorative background */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-[#0070C9]/10 blur-3xl" />
        <div className="absolute -right-40 -bottom-40 h-96 w-96 rounded-full bg-[#00AEEF]/10 blur-3xl" />

        <div className="absolute top-1/2 left-1/2 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#0070C9]/5 blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        {/* Branding */}
        <div className="mb-10 space-y-4 text-center">
          <div className="flex justify-center items-center">
            <img src={"/metis-owl.png"} className="h-36 w-36" />
          </div>

          <div>
            <h1 className="text-4xl font-bold tracking-tight text-[#12344D]">
              Metis
            </h1>

            <p className="pt-1 text-sm leading-relaxed text-muted-foreground">
              Event analytics, simplified.
            </p>
          </div>
        </div>

        {/* Main card */}
        <div className="rounded-2xl border border-[#DCECF8] bg-white p-7 shadow-xl shadow-[#0070C9]/5">
          <div className="mb-6 space-y-1">
            <h2 className="text-lg font-semibold text-[#12344D]">
              Welcome back
            </h2>

            <p className="text-sm text-muted-foreground">
              Select your company to view your event analytics.
            </p>
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-[#12344D]">
              Company
            </label>

            <Select
              value={company}
              onValueChange={setCompany}
              disabled={loading || !!error}
            >
              <SelectTrigger className="w-full border-[#D5E8F7] bg-white text-[#12344D] focus:border-[#0070C9] focus:ring-[#0070C9]/20">
                <SelectValue
                  placeholder={
                    loading ? "Loading companies..." : "Select your company"
                  }
                />
              </SelectTrigger>

              <SelectContent className="border-[#D5E8F7]">
                {companies.map((company) => (
                  <SelectItem
                    key={company}
                    value={company}
                    className="focus:bg-[#EAF5FF] focus:text-[#0065B3]"
                  >
                    {company}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>

          <Button
            className="mt-6 w-full bg-[#0070C9] shadow-sm shadow-[#0070C9]/20 transition-all hover:bg-[#0056A6] hover:shadow-md hover:shadow-[#0070C9]/25 disabled:bg-[#9CCFF0] disabled:text-white"
            disabled={!company || loading}
            onClick={handleContinue}
          >
            Continue
          </Button>
        </div>

        {/* Footer branding */}
        <p className="mt-6 text-center text-xs text-[#6B879B]">
          Metis, developed by Data X Interns
        </p>
      </div>
    </main>
  )
}
