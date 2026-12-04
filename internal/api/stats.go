package api

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"sourcegit-remote/internal/git"
)

func (s *Server) statistics(c *gin.Context) {
	repos := s.Store.Repos()
	if len(repos) == 0 {
		writeJSON(c, http.StatusOK, &git.StatisticsReport{Authors: []git.StatisticsAuthor{}, Samples: []git.StatisticsSample{}})
		return
	}
	mode := git.StatisticsMode(c.DefaultQuery("mode", "all"))
	max, _ := strconv.Atoi(c.DefaultQuery("max", "200000"))
	reports := make([]*git.StatisticsReport, 0, len(repos))
	for _, repo := range repos {
		r, err := git.Statistics(c.Request.Context(), repo.AbsPath, mode, max, c.Query("branch"), c.Query("author"))
		if err == nil { reports = append(reports, r) }
	}
	writeJSON(c, http.StatusOK, git.MergeStatistics(reports))
}

func (s *Server) repoStatistics(c *gin.Context) {
	repo, ok := s.repoOr404(c)
	if !ok { return }
	s.repoStatisticsFor(c, repo.AbsPath)
}

func (s *Server) repoStatisticsFor(c *gin.Context, path string) {
	mode := git.StatisticsMode(c.DefaultQuery("mode", "all"))
	max, _ := strconv.Atoi(c.DefaultQuery("max", "10000"))
	report, err := git.Statistics(c.Request.Context(), path, mode, max, c.Query("branch"), c.Query("author"))
	if err != nil { internalError(c, err); return }
	writeJSON(c, http.StatusOK, report)
}
