import FusionMonitor from './FusionMonitor'

const LiveMonitor = ({ isActive = true }: { isActive?: boolean }) => {
  return (
    <div className="h-full min-h-0">
      <FusionMonitor isActive={isActive} />
    </div>
  )
}

export default LiveMonitor
