package git

import (
	"context"
	"sort"
	"strconv"
	"strings"
	"time"
)

// StatisticsMode 统计范围。
type StatisticsMode string

const (
	StatsAll   StatisticsMode = "all"
	StatsMonth StatisticsMode = "month"
	StatsWeek  StatisticsMode = "week"
)

// StatisticsAuthor 作者提交数。
type StatisticsAuthor struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Count int    `json:"count"`
}

// StatisticsSample 时间采样点（用于柱状图）。
type StatisticsSample struct {
	Label string `json:"label"`
	Time  string `json:"time"`
	Total int    `json:"total"`
	User  int    `json:"user,omitempty"`
}

// StatisticsReport 统计报告。
type StatisticsReport struct {
	Mode    StatisticsMode      `json:"mode"`
	Total   int                 `json:"total"`
	Authors []StatisticsAuthor  `json:"authors"`
	Samples []StatisticsSample  `json:"samples"`
	MaxValue int                `json:"maxValue"`
}

// Statistics 计算提交统计（对应 SourceGit Commands/Statistics.cs + Models/Statistics.cs）。
func Statistics(ctx context.Context, path string, mode StatisticsMode, max int, branch string, authorEmail string) (*StatisticsReport, error) {
	if max <= 0 { max = 10000 }
	args := []string{"log", "--date-order", "-n", strconv.Itoa(max), "--format=%ct$%aN±%aE"}
	if branch == "" {
		args = append(args, "--branches", "--remotes")
	} else {
		args = append(args, branch)
	}
	out, _, err := Run(ctx, path, args...)
	if err != nil {
		return nil, err
	}

	now := time.Now()
	var start, end time.Time
	switch mode {
	case StatsWeek:
		wd := int(now.Weekday())
		if wd == 0 { wd = 7 }
		start = time.Date(now.Year(), now.Month(), now.Day()-wd+1, 0, 0, 0, 0, now.Location())
		end = start.AddDate(0, 0, 6)
	case StatsMonth:
		start = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
		end = start.AddDate(0, 1, -1)
	}

	all := map[string]int{}
	userSamples := map[string]int{}
	authorCounts := map[string]*StatisticsAuthor{}
	total := 0

	for _, line := range SplitLines(out) {
		parts := strings.SplitN(line, "$", 2)
		if len(parts) != 2 { continue }
		ts, err := strconv.ParseInt(strings.TrimSpace(parts[0]), 10, 64)
		if err != nil { continue }
		t := time.Unix(ts, 0)
		nameEmail := strings.SplitN(parts[1], "±", 2)
		if len(nameEmail) != 2 { continue }
		name, email := nameEmail[0], nameEmail[1]

		var key string
		switch mode {
		case StatsWeek, StatsMonth:
			key = t.Format("2006-01-02")
		default:
			key = t.Format("2006-01")
		}

		// 范围过滤
		if (mode == StatsWeek || mode == StatsMonth) && (t.Before(start) || t.After(end)) { continue }

		all[key]++
		if authorEmail != "" && authorEmail == email { userSamples[key]++ }
		total++
		if a, ok := authorCounts[email]; ok {
			a.Count++
		} else {
			authorCounts[email] = &StatisticsAuthor{Name: name, Email: email, Count: 1}
		}
	}

	authors := make([]StatisticsAuthor, 0, len(authorCounts))
	for _, a := range authorCounts { authors = append(authors, *a) }
	sort.Slice(authors, func(i, j int) bool { return authors[i].Count > authors[j].Count })

	// 补齐区间内的空采样点
	keys := make([]string, 0, len(all))
	if mode == StatsWeek || mode == StatsMonth {
		for d := start; !d.After(end); d = d.AddDate(0, 0, 1) {
			k := d.Format("2006-01-02")
			if _, ok := all[k]; !ok { all[k] = 0 }
		}
	}
	for k := range all { keys = append(keys, k) }
	sort.Strings(keys)

	samples := make([]StatisticsSample, 0, len(keys))
	maxValue := 0
	for _, k := range keys {
		var label string
		switch mode {
		case StatsWeek:
			if t, err := time.Parse("2006-01-02", k); err == nil { label = strings.ToUpper(t.Weekday().String()[:3]) }
		case StatsMonth:
			label = k[5:]
		default:
			label = k
		}
		v := all[k]
		if v > maxValue { maxValue = v }
		samples = append(samples, StatisticsSample{Label: label, Time: k, Total: v, User: userSamples[k]})
	}
	if maxValue < 8 { maxValue = 8 }

	return &StatisticsReport{Mode: mode, Total: total, Authors: authors, Samples: samples, MaxValue: maxValue}, nil
}

// MergeStatistics 合并多个仓库的统计报告。
func MergeStatistics(reports []*StatisticsReport) *StatisticsReport {
	merged := &StatisticsReport{
		Authors: []StatisticsAuthor{},
		Samples: []StatisticsSample{},
	}
	if len(reports) == 0 { return merged }
	merged.Mode = reports[0].Mode

	authorMap := map[string]int{}
	authorNames := map[string]string{}
	sampleMap := map[string]StatisticsSample{}
	for _, r := range reports {
		merged.Total += r.Total
		for _, a := range r.Authors {
			authorMap[a.Email] += a.Count
			authorNames[a.Email] = a.Name
		}
		for _, sp := range r.Samples {
			cur := sampleMap[sp.Time]
			cur.Label = sp.Label
			cur.Time = sp.Time
			cur.Total += sp.Total
			cur.User += sp.User
			sampleMap[sp.Time] = cur
		}
	}
	for email, count := range authorMap {
		merged.Authors = append(merged.Authors, StatisticsAuthor{Name: authorNames[email], Email: email, Count: count})
	}
	for _, sp := range sampleMap {
		merged.Samples = append(merged.Samples, sp)
		if sp.Total > merged.MaxValue { merged.MaxValue = sp.Total }
	}
	sort.Slice(merged.Authors, func(i, j int) bool { return merged.Authors[i].Count > merged.Authors[j].Count })
	sort.Slice(merged.Samples, func(i, j int) bool { return merged.Samples[i].Time > merged.Samples[j].Time })
	if merged.MaxValue < 8 { merged.MaxValue = 8 }
	return merged
}
