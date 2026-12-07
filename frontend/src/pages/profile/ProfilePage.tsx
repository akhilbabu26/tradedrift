import ProfileHeader from '../../components/profile/ProfileHeader'
import ProfileHeroCard from '../../components/profile/ProfileHeroCard'
import TradingProfileCard from '../../components/profile/TradingProfileCard'
import AssetOverviewCard from '../../components/profile/AssetOverviewCard'
import AccountPreferencesCard from '../../components/profile/AccountPreferencesCard'
import SecurityShortcutCard from '../../components/profile/SecurityShortcutCard'
import ProfileInsightsSection from '../../components/profile/ProfileInsightsSection'
import GlobalFooter from '../../components/layout/GlobalFooter'
import { useProfileData } from '../../hooks/useProfileData'

/**
 * ProfilePage — Authenticated route at /profile.
 *
 * Connected to live backend APIs via useProfileData.
 * Shows account identity, trading statistics, real asset distribution,
 * terminal preferences, security status, and trading insights.
 */
export default function ProfilePage() {
  const { metrics, assets, preferences, security, insights } = useProfileData()

  return (
    <div className="flex-1 overflow-y-auto bg-[#0a0b0e] text-[#f5f7fa]">
      <div className="w-full px-2 py-5 flex flex-col gap-5">
        {/* Page Header */}
        <ProfileHeader />

        {/* Profile Hero & Account Information */}
        <ProfileHeroCard />

        {/* 2-Column Balanced Trading & Preferences Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          <div className="h-full [&>*]:h-full">
            <TradingProfileCard metrics={metrics} />
          </div>
          <div className="h-full [&>*]:h-full">
            <AssetOverviewCard assets={assets} />
          </div>
          <div className="h-full [&>*]:h-full">
            <AccountPreferencesCard preferences={preferences} />
          </div>
          <div className="h-full [&>*]:h-full">
            <SecurityShortcutCard security={security} />
          </div>
        </div>

        {/* Profile Insights */}
        <ProfileInsightsSection insights={insights} />

        {/* Page Footer */}
        <GlobalFooter />
      </div>
    </div>
  )
}
