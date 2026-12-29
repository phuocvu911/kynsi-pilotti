package httpapi

import (
	"net/http"
	"regexp"
)

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

// idInPath reads {id}, a UUID, from the path. When it can't, it answers that notFound and returns false.
func idInPath(w http.ResponseWriter, r *http.Request, notFound error) (string, bool) {
	id := r.PathValue("id")
	if !uuidPattern.MatchString(id) {
		writeError(w, http.StatusNotFound, notFound.Error())
		return "", false
	}
	return id, true
}
